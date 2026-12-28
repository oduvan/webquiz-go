package server

import (
	"encoding/json"
	"net/http"

	"github.com/oduvan/webquiz-go/internal/wifi"
)

// The Wi-Fi tab of the file manager (new in the Go version). It works only on
// a Raspberry Pi with the ready-made image, which tells the program where its
// wifi.conf is (Options.WiFiConfig). The passwords are never sent to the page.

const noWiFiText = "This computer has no Wi-Fi settings that WebQuiz can change"

// wifiReply is the answer of both routes: the path of the file and its
// settings, and a message after a save.
type wifiReply struct {
	Path     string        `json:"path"`
	Settings wifi.Settings `json:"settings"`
	Message  string        `json:"message,omitempty"`
}

// filesWiFi is GET /api/files/wifi.
func (s *Server) filesWiFi(w http.ResponseWriter, _ *http.Request) error {
	if s.wifiConfig == "" {
		return writeError(w, http.StatusNotFound, noWiFiText)
	}
	settings, err := wifi.Load(s.wifiConfig)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, wifiReply{Path: s.wifiConfig, Settings: settings})
}

// filesSaveWiFi is PUT /api/files/wifi with a wifi.Change. It only writes the
// file: the device uses it at its next start.
func (s *Server) filesSaveWiFi(w http.ResponseWriter, r *http.Request) error {
	if s.wifiConfig == "" {
		return writeError(w, http.StatusNotFound, noWiFiText)
	}
	body, err := readBody(r)
	if err != nil {
		return err
	}
	var change wifi.Change
	if err := json.Unmarshal(body, &change); err != nil {
		return writeError(w, http.StatusBadRequest, "Invalid JSON: "+err.Error())
	}

	s.wifiMu.Lock() // a save reads the file and writes it back
	defer s.wifiMu.Unlock()
	settings, problems, err := wifi.Save(s.wifiConfig, change)
	if err != nil {
		return err
	}
	if len(problems) > 0 {
		return writeJSON(w, http.StatusBadRequest, map[string]any{"error": "The Wi-Fi settings were not saved", "errors": problems})
	}
	s.log.Info("Wi-Fi settings saved: " + s.wifiConfig)
	return writeJSON(w, http.StatusOK, wifiReply{
		Path:     s.wifiConfig,
		Settings: settings,
		Message:  "Wi-Fi settings saved. Restart the Raspberry Pi to use them.",
	})
}
