package server_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/oduvan/webquiz-go/internal/server"
	"github.com/oduvan/webquiz-go/internal/testutil"
)

// Tests of the Wi-Fi tab of the file manager. The rules for the values and
// the file are tested in internal/wifi.

const wifiFile = "SSID=\"home\"\nPASSWORD=\"home-secret\"\nHOTSPOT_SSID=\"quiz\"\nHOTSPOT_PASSWORD=\"hotspot-secret\"\n"

// wifiServer is a server on a "Raspberry Pi" with this wifi.conf.
func wifiServer(t *testing.T, content string) (*testutil.TestServer, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "wifi.conf")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return testutil.StartServer(t, testutil.Options{ServerOptions: server.Options{WiFiConfig: path}}), path
}

func TestWiFiSettingsAreOnlyOnTheRaspberryPi(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, testutil.Options{})
	if boot := pageBoot(t, ts.GetJSON(t, "/files/").Text()); boot["wifi"] != false {
		t.Errorf("boot data %v", boot)
	}
	admin := ts.AdminClient(t, "test123")
	for _, res := range []*testutil.Response{admin.GetJSON(t, "/api/files/wifi"), admin.Put(t, "/api/files/wifi", map[string]any{"ssid": "a"})} {
		if res.Status != 404 || res.JSON(t)["error"] == nil {
			t.Errorf("%d %s", res.Status, res.Body)
		}
	}
}

func TestWiFiSettingsNeedTheAdmin(t *testing.T) {
	t.Parallel()
	ts, path := wifiServer(t, wifiFile)
	if res := ts.GetJSON(t, "/api/files/wifi"); res.Status != 401 {
		t.Errorf("GET without a login: %d %s", res.Status, res.Body)
	}
	if res := ts.Put(t, "/api/files/wifi", map[string]any{"ssid": "evil", "password": "12345678", "address": "automatic"}); res.Status != 401 {
		t.Errorf("PUT without a login: %d %s", res.Status, res.Body)
	}
	if res := ts.AdminClient(t, "test123").GetJSON(t, "/api/files/wifi", testutil.FromIP("8.8.8.8")); res.Status != 403 {
		t.Errorf("GET from the internet: %d %s", res.Status, res.Body)
	}
	if got := readTestFile(t, path); got != wifiFile {
		t.Errorf("the file changed: %s", got)
	}
}

func TestWiFiSettingsLoadAndSave(t *testing.T) {
	t.Parallel()
	ts, path := wifiServer(t, wifiFile)
	// The page is sent before the login, so it only says that there is a tab.
	page := ts.GetJSON(t, "/files/").Text()
	if boot := pageBoot(t, page); boot["wifi"] != true || strings.Contains(page, "home-secret") {
		t.Errorf("boot data %v", boot)
	}

	admin := ts.AdminClient(t, "test123")
	res := admin.GetJSON(t, "/api/files/wifi")
	want := `{"path":` + jsonText(path) + `,"settings":{"ssid":"home","password_set":true,"address":"automatic","ip":"","gateway":"","dns":"","prefix":"","hotspot_ssid":"quiz","hotspot_password_set":true}}`
	if res.Status != 200 || string(res.Body) != want {
		t.Errorf("%d %s\nwant %s", res.Status, res.Body, want)
	}

	res = admin.Put(t, "/api/files/wifi", map[string]any{
		"ssid": "school", "password": "school-secret", "address": "fixed",
		"ip": "192.168.1.50", "gateway": "192.168.1.1", "dns": "8.8.8.8", "prefix": "24", "hotspot_ssid": "quiz",
	})
	if res.Status != 200 || strings.Contains(string(res.Body), "secret") {
		t.Fatalf("%d %s", res.Status, res.Body)
	}
	data := res.JSON(t)
	if settings := data["settings"].(map[string]any); settings["ssid"] != "school" || settings["address"] != "fixed" || !strings.Contains(data["message"].(string), "Restart") {
		t.Errorf("reply %v", data)
	}
	saved := "SSID='school'\nPASSWORD='school-secret'\nHOTSPOT_SSID='quiz'\nHOTSPOT_PASSWORD='hotspot-secret'\n" +
		"IPADDR='192.168.1.50'\nGATEWAY='192.168.1.1'\nDNS='8.8.8.8'\nIPPREFIX='24'\n"
	if got := readTestFile(t, path); got != saved {
		t.Errorf("file:\n%s\nwant:\n%s", got, saved)
	}
	if log := readTestFile(t, ts.Server.LogFile()); !strings.Contains(log, "Wi-Fi settings saved") || strings.Contains(log, "secret") {
		t.Errorf("log:\n%s", log)
	}
}

func TestWiFiSettingsRefused(t *testing.T) {
	t.Parallel()
	ts, path := wifiServer(t, wifiFile)
	admin := ts.AdminClient(t, "test123")
	res := admin.Put(t, "/api/files/wifi", map[string]any{"ssid": "school", "password": "short", "address": "automatic"})
	if want := `["The password of the Wi-Fi network must have from 8 to 63 characters."]`; res.Status != 400 || jsonText(res.JSON(t)["errors"]) != want {
		t.Errorf("%d %s", res.Status, res.Body)
	}
	for _, body := range []any{"not json", []any{"ssid"}, map[string]any{"ssid": 5}} {
		if res := admin.Put(t, "/api/files/wifi", body); res.Status != 400 || res.JSON(t)["error"] == nil {
			t.Errorf("%v: %d %s", body, res.Status, res.Body)
		}
	}
	if got := readTestFile(t, path); got != wifiFile {
		t.Errorf("a refused save changed the file: %s", got)
	}
}
