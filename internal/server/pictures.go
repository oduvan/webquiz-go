package server

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"golang.org/x/crypto/chacha20"

	"github.com/oduvan/webquiz-go/internal/pyval"
	"github.com/oduvan/webquiz-go/internal/quiz"
)

// The quiz page downloads all pictures of the quiz while the student fills in
// the form, so during the quiz they show at once, also on a slow network. The
// Python page downloaded the plain files, so everybody could look at them
// before the quiz. Here they come encrypted, under a name that says nothing,
// and question-start gives the key together with the question.
//
// After the registration the page also knows which pictures each question
// needs (question_pictures). It downloads them in the student's order and asks
// for a question when its pictures are here, so the time of the question does
// not run while a picture is still on its way.
//
// The cipher is ChaCha20: the page has to decrypt in its own code
// (web/src/quiz/pictures.ts), because browsers have no crypto.subtle on a
// plain http address.

// lockedPicture is how the page finds and unlocks a downloaded picture.
type lockedPicture struct {
	ID  string `json:"id"`  // the name in /api/picture/{id}
	Key string `json:"key"` // 32 bytes in hex
}

// lockPicture gives the id and the key of a picture; false when there is no
// such file. Both follow from the path, the version of the file and a secret
// that lives as long as the server. So a page that was opened before the quiz
// was started again can still use its pictures, and an id always means the
// same bytes. Every version has its own key, so the nonce can stay zero.
func (s *Server) lockPicture(path string) (lockedPicture, bool) {
	root, name, err := s.pictureFile(path)
	if err != nil {
		return lockedPicture{}, false
	}
	defer root.Close()
	info, err := root.Stat(name)
	if err != nil || !info.Mode().IsRegular() {
		return lockedPicture{}, false
	}
	version := fmt.Sprintf("%s\x00%d\x00%d", path, info.ModTime().UnixNano(), info.Size())
	derive := func(what string) []byte {
		mac := hmac.New(sha256.New, s.pictureSecret)
		mac.Write([]byte(what + "\x00" + version))
		return mac.Sum(nil)
	}
	return lockedPicture{ID: hex.EncodeToString(derive("id")[:16]), Key: hex.EncodeToString(derive("key"))}, true
}

// pictureFile is the pictures folder and the file name of a picture path
// ("/imgs/<name>"). The folder is an os.Root: a name cannot leave it.
func (s *Server) pictureFile(path string) (*os.Root, string, error) {
	name := strings.TrimPrefix(path, "/imgs/")
	if decoded, err := url.PathUnescape(name); err == nil {
		name = decoded // a quiz file may say "/imgs/my%20picture.png"
	}
	root, err := os.OpenRoot(filepath.Join(s.quizzesDir, "imgs"))
	return root, name, err
}

// questionPictures is the paths of the question's picture and picture options
// that are files of quizzes/imgs ("/imgs/<name>").
func questionPictures(question quiz.Question) []string {
	options, _ := pyval.List(question["options"])
	paths := []string{}
	for _, value := range append([]any{question["image"]}, options...) {
		if path, ok := value.(string); ok && strings.HasPrefix(path, "/imgs/") && !slices.Contains(paths, path) {
			paths = append(paths, path)
		}
	}
	return paths
}

// questionPictureIDs is the ids of the question's pictures.
func (s *Server) questionPictureIDs(question quiz.Question) []string {
	ids := []string{}
	for _, path := range questionPictures(question) {
		if picture, ok := s.lockPicture(path); ok {
			ids = append(ids, picture.ID)
		}
	}
	return ids
}

// pictureIDsLocked is the ids of all pictures of the running quiz, in the
// order of its questions. The caller holds mu.
func (s *Server) pictureIDsLocked() []string {
	ids := []string{}
	for _, question := range s.quiz.Questions {
		for _, id := range s.questionPictureIDs(question) {
			if !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
	}
	return ids
}

// picturesByQuestionLocked is question id -> ids of its pictures, for the
// questions that have some. The caller holds mu.
func (s *Server) picturesByQuestionLocked() map[int][]string {
	pictures := map[int][]string{}
	for _, question := range s.quiz.Questions {
		if ids := s.questionPictureIDs(question); len(ids) > 0 {
			pictures[question.ID()] = ids
		}
	}
	return pictures
}

// servePicture is GET /api/picture/{id}: an encrypted picture of the running quiz.
func (s *Server) servePicture(w http.ResponseWriter, r *http.Request) error {
	paths := []string{}
	s.withLock(func() {
		for _, question := range s.quiz.Questions {
			paths = append(paths, questionPictures(question)...)
		}
	})
	for _, path := range paths {
		picture, ok := s.lockPicture(path)
		if !ok || picture.ID != r.PathValue("id") {
			continue
		}
		return s.sendPicture(w, r, path, picture)
	}
	writeText(w, http.StatusNotFound, "404: Not Found")
	return nil
}

// sendPicture sends the encrypted file.
func (s *Server) sendPicture(w http.ResponseWriter, r *http.Request, path string, picture lockedPicture) error {
	root, name, err := s.pictureFile(path)
	if err != nil {
		return err
	}
	defer root.Close()
	file, err := root.Open(name)
	if err != nil {
		return err
	}
	defer file.Close()
	key, err := hex.DecodeString(picture.Key)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	// The id always means the same bytes, so a reload of the page asks for nothing
	w.Header().Set("Cache-Control", "private, max-age=86400, immutable")
	w.Header().Set("ETag", `"`+picture.ID+`"`)
	// ServeContent also sends the rest of a picture after a broken download (Range)
	http.ServeContent(w, r, "", time.Time{}, &lockedReader{file: file, key: key})
	return nil
}

// lockedReader encrypts a file while it is read. Many students download big
// pictures at the same time, so whole files must not wait in memory.
type lockedReader struct {
	file   io.ReadSeeker
	key    []byte
	cipher *chacha20.Cipher // nil until the first Read after a Seek
}

const chachaBlock = 64

func (l *lockedReader) Seek(offset int64, whence int) (int64, error) {
	l.cipher = nil
	return l.file.Seek(offset, whence)
}

func (l *lockedReader) Read(p []byte) (int, error) {
	if l.cipher == nil {
		at, err := l.file.Seek(0, io.SeekCurrent)
		if err != nil {
			return 0, err
		}
		cipher, err := chacha20.NewUnauthenticatedCipher(l.key, make([]byte, chacha20.NonceSize))
		if err != nil {
			return 0, err
		}
		cipher.SetCounter(uint32(at / chachaBlock))
		skipped := make([]byte, at%chachaBlock)
		cipher.XORKeyStream(skipped, skipped)
		l.cipher = cipher
	}
	n, err := l.file.Read(p)
	l.cipher.XORKeyStream(p[:n], p[:n])
	return n, err
}
