package server

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/oduvan/webquiz-go/internal/wifi"
)

// The Wi-Fi tab of the file manager (new in the Go version). It works only on
// a Raspberry Pi with the ready-made image, which tells the program where its
// wifi.conf is (Options.WiFiConfig). The saved networks are in the folder
// "wifi" next to it. The passwords are sent to the page only for the text view.

const noWiFiText = "This computer has no Wi-Fi settings that WebQuiz can change"

// wifiReply is the answer of every route but the text ones: everything that
// the tab shows, and after a change a message.
type wifiReply struct {
	Path     string         `json:"path"`
	Settings wifi.Settings  `json:"settings"`
	Folder   string         `json:"folder"`
	Networks []wifi.Network `json:"networks"`
	Message  string         `json:"message,omitempty"`
	Name     string         `json:"name,omitempty"` // the new saved network
}

// wifiBody is what the page sends to save: the form, or the text of the file.
type wifiBody struct {
	wifi.Change
	Name    string  `json:"name"` // of a new saved network
	Content *string `json:"content"`
}

// wifiRoute is a handler that needs the Wi-Fi files. It runs alone, because a
// change reads a file and writes it back. The body is read before that, so a
// slow browser does not hold up the others.
func (s *Server) wifiRoute(handle func(http.ResponseWriter, *http.Request, wifi.Files) error) handlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		if s.wifiConfig == "" {
			return writeError(w, http.StatusNotFound, noWiFiText)
		}
		data, err := readBody(r)
		if err != nil {
			return err
		}
		r.Body = io.NopCloser(bytes.NewReader(data))

		s.wifiMu.Lock()
		defer s.wifiMu.Unlock()
		err = handle(w, r, wifi.FilesOf(s.wifiConfig))
		switch {
		case errors.Is(err, wifi.ErrNoFile):
			return writeError(w, http.StatusNotFound, err.Error())
		case errors.Is(err, wifi.ErrName), errors.Is(err, wifi.ErrExists), errors.Is(err, wifi.ErrNoValues):
			return writeError(w, http.StatusBadRequest, err.Error())
		}
		return err
	}
}

// readWiFiBody reads the body of a save. When it is wrong, the answer is
// written already and ok is false.
func readWiFiBody(w http.ResponseWriter, r *http.Request) (body wifiBody, ok bool, err error) {
	data, err := readBody(r)
	if err != nil {
		return body, false, err
	}
	if err := json.Unmarshal(data, &body); err != nil {
		return body, false, writeError(w, http.StatusBadRequest, "Invalid JSON: "+err.Error())
	}
	return body, true, nil
}

func writeWiFiState(w http.ResponseWriter, files wifi.Files, message, name string) error {
	settings, err := wifi.Load(files.Active)
	if err != nil {
		return err
	}
	networks, err := files.Networks()
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, wifiReply{
		Path: files.Active, Settings: settings, Folder: files.Folder, Networks: networks, Message: message, Name: name,
	})
}

func writeWiFiProblems(w http.ResponseWriter, problems []string) error {
	return writeJSON(w, http.StatusBadRequest, map[string]any{"error": "The Wi-Fi settings were not saved", "errors": problems})
}

// filesWiFi is GET /api/files/wifi.
func (s *Server) filesWiFi(w http.ResponseWriter, _ *http.Request, files wifi.Files) error {
	return writeWiFiState(w, files, "", "")
}

// filesWiFiText is GET /api/files/wifi/text: wifi.conf with its passwords.
func (s *Server) filesWiFiText(w http.ResponseWriter, _ *http.Request, files wifi.Files) error {
	text, err := wifi.Text(files.Active)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, map[string]string{"content": text})
}

// filesSaveWiFi is PUT /api/files/wifi. It only writes wifi.conf: the device
// uses it at its next start.
func (s *Server) filesSaveWiFi(w http.ResponseWriter, r *http.Request, files wifi.Files) error {
	body, ok, err := readWiFiBody(w, r)
	if !ok {
		return err
	}
	var problems []string
	if body.Content != nil {
		problems, err = wifi.SaveText(files.Active, *body.Content)
	} else {
		_, problems, err = wifi.Save(files.Active, body.Change)
	}
	if err != nil {
		return err
	}
	if len(problems) > 0 {
		return writeWiFiProblems(w, problems)
	}
	s.log.Info("Wi-Fi settings saved: " + files.Active)
	return writeWiFiState(w, files, "Wi-Fi settings saved. Restart the Raspberry Pi to use them.", "")
}

// filesWiFiNetworkText is GET /api/files/wifi/networks/{name}/text.
func (s *Server) filesWiFiNetworkText(w http.ResponseWriter, r *http.Request, files wifi.Files) error {
	text, err := files.NetworkText(r.PathValue("name"))
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, map[string]string{"content": text})
}

// filesAddWiFiNetwork is POST /api/files/wifi/networks: a new saved network.
func (s *Server) filesAddWiFiNetwork(w http.ResponseWriter, r *http.Request, files wifi.Files) error {
	body, ok, err := readWiFiBody(w, r)
	if !ok {
		return err
	}
	name, problems, err := files.Add(body.Name, body.Change, body.Content)
	if err != nil {
		return err
	}
	if len(problems) > 0 {
		return writeWiFiProblems(w, problems)
	}
	s.log.Info("Wi-Fi network saved: " + name)
	return writeWiFiState(w, files, savedNetworkText(name), name)
}

// filesSaveWiFiNetwork is PUT /api/files/wifi/networks/{name}.
func (s *Server) filesSaveWiFiNetwork(w http.ResponseWriter, r *http.Request, files wifi.Files) error {
	body, ok, err := readWiFiBody(w, r)
	if !ok {
		return err
	}
	name := r.PathValue("name")
	problems, err := files.Update(name, body.Change, body.Content)
	if err != nil {
		return err
	}
	if len(problems) > 0 {
		return writeWiFiProblems(w, problems)
	}
	s.log.Info("Wi-Fi network saved: " + name)
	return writeWiFiState(w, files, savedNetworkText(name), "")
}

func savedNetworkText(name string) string {
	return `The network "` + name + `" is saved. To join it, press "Use" and restart the Raspberry Pi.`
}

// filesDeleteWiFiNetwork is DELETE /api/files/wifi/networks/{name}.
func (s *Server) filesDeleteWiFiNetwork(w http.ResponseWriter, r *http.Request, files wifi.Files) error {
	name := r.PathValue("name")
	if err := files.Delete(name); err != nil {
		return err
	}
	s.log.Info("Wi-Fi network deleted: " + name)
	return writeWiFiState(w, files, `The network "`+name+`" is deleted.`, "")
}

// filesUseWiFiNetwork is POST /api/files/wifi/networks/{name}/use: the saved
// network goes into wifi.conf.
func (s *Server) filesUseWiFiNetwork(w http.ResponseWriter, r *http.Request, files wifi.Files) error {
	name := r.PathValue("name")
	kept, err := files.Use(name)
	if err != nil {
		return err
	}
	s.log.Info("Wi-Fi network put into " + files.Active + ": " + name)
	message := `Restart the Raspberry Pi to join the network "` + name + `".`
	if kept != "" {
		message += ` The network it used before is now in the list as "` + kept + `".`
	}
	return writeWiFiState(w, files, message, "")
}
