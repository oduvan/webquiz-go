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

var wifiRoutes = []string{
	"GET /api/files/wifi", "PUT /api/files/wifi", "GET /api/files/wifi/text", "POST /api/files/wifi/networks",
	"GET /api/files/wifi/networks/school/text", "PUT /api/files/wifi/networks/school",
	"DELETE /api/files/wifi/networks/school", "POST /api/files/wifi/networks/school/use",
}

// saveNetwork writes a file into the folder of saved networks.
func saveNetwork(t *testing.T, wifiConf, name, content string) string {
	t.Helper()
	path := filepath.Join(filepath.Dir(wifiConf), "wifi", name+".conf")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestWiFiSettingsAreOnlyOnTheRaspberryPi(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, testutil.Options{})
	if boot := pageBoot(t, ts.GetJSON(t, "/files/").Text()); boot["wifi"] != false {
		t.Errorf("boot data %v", boot)
	}
	admin := ts.AdminClient(t, "test123")
	for _, route := range wifiRoutes {
		method, path, _ := strings.Cut(route, " ")
		if res := admin.Do(t, method, path, map[string]any{"ssid": "a"}); res.Status != 404 || res.JSON(t)["error"] == nil {
			t.Errorf("%s: %d %s", route, res.Status, res.Body)
		}
	}
}

func TestWiFiSettingsNeedTheAdmin(t *testing.T) {
	t.Parallel()
	ts, path := wifiServer(t, wifiFile)
	const school = "SSID=school\nPASSWORD=school-secret\n"
	schoolPath := saveNetwork(t, path, "school", school)
	for _, route := range wifiRoutes {
		method, address, _ := strings.Cut(route, " ")
		res := ts.Do(t, method, address, map[string]any{"ssid": "evil", "password": "12345678", "address": "automatic"})
		if res.Status != 401 || strings.Contains(res.Text(), "secret") {
			t.Errorf("%s without a login: %d %s", route, res.Status, res.Body)
		}
	}
	if got := readTestFile(t, schoolPath); got != school {
		t.Errorf("the saved network changed: %s", got)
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
	want := `{"path":` + jsonText(path) + `,"settings":{"ssid":"home","password_set":true,"address":"automatic","ip":"","gateway":"","dns":"","prefix":"","hotspot_ssid":"quiz","hotspot_password_set":true},` +
		`"folder":` + jsonText(filepath.Join(filepath.Dir(path), "wifi")) + `,"networks":[]}`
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

func TestWiFiTextOfTheFile(t *testing.T) {
	t.Parallel()
	ts, path := wifiServer(t, wifiFile)
	admin := ts.AdminClient(t, "test123")
	if res := admin.GetJSON(t, "/api/files/wifi/text"); res.Status != 200 || res.JSON(t)["content"] != wifiFile {
		t.Errorf("%d %s", res.Status, res.Body)
	}
	text := "# room 5\nSSID='by hand'\nPASSWORD='hand-secret'\n"
	res := admin.Put(t, "/api/files/wifi", map[string]any{"content": text})
	if res.Status != 200 || strings.Contains(res.Text(), "secret") || res.JSON(t)["settings"].(map[string]any)["ssid"] != "by hand" {
		t.Errorf("%d %s", res.Status, res.Body)
	}
	res = admin.Put(t, "/api/files/wifi", map[string]any{"content": text + "reboot\n"})
	if res.Status != 400 || !strings.Contains(jsonText(res.JSON(t)["errors"]), "Line 4: ") {
		t.Errorf("%d %s", res.Status, res.Body)
	}
	if got := readTestFile(t, path); got != text {
		t.Errorf("file:\n%s", got)
	}
}

func TestWiFiSavedNetworks(t *testing.T) {
	t.Parallel()
	ts, path := wifiServer(t, wifiFile)
	saveNetwork(t, path, "office", "SSID=office\nPASSWORD=office-secret\n")
	admin := ts.AdminClient(t, "test123")
	// networks describes the list in a reply: "name:use"
	networks := func(res *testutil.Response) string {
		t.Helper()
		if res.Status != 200 || strings.Contains(res.Text(), "secret") {
			t.Fatalf("%d %s", res.Status, res.Body)
		}
		out := []string{}
		for _, item := range res.JSON(t)["networks"].([]any) {
			network := item.(map[string]any)
			out = append(out, network["name"].(string)+":"+network["use"].(string))
		}
		return strings.Join(out, " ")
	}
	if got := networks(admin.GetJSON(t, "/api/files/wifi")); got != "office:" {
		t.Errorf("got %s", got)
	}

	res := admin.PostJSON(t, "/api/files/wifi/networks", map[string]any{"name": "", "ssid": "School 5", "password": "school-secret", "address": "automatic"})
	if got := networks(res); got != "School-5: office:" || res.JSON(t)["name"] != "School-5" {
		t.Errorf("got %s", res.Body)
	}
	if got := networks(admin.Put(t, "/api/files/wifi/networks/School-5", map[string]any{"content": "SSID='School'\nPASSWORD='new-secret'\n"})); got != "School-5: office:" {
		t.Errorf("got %s", got)
	}
	if res := admin.GetJSON(t, "/api/files/wifi/networks/School-5/text"); res.JSON(t)["content"] != "SSID='School'\nPASSWORD='new-secret'\n" {
		t.Errorf("%d %s", res.Status, res.Body)
	}

	// The network that the device had is not lost
	res = admin.PostJSON(t, "/api/files/wifi/networks/School-5/use", nil)
	if got := networks(res); got != "School-5:in_use home: office:" || !strings.Contains(res.JSON(t)["message"].(string), `in the list as "home"`) {
		t.Errorf("got %s", res.Body)
	}
	want := "SSID='School'\nPASSWORD='new-secret'\nHOTSPOT_SSID='quiz'\nHOTSPOT_PASSWORD='hotspot-secret'\n"
	if got := readTestFile(t, path); got != want {
		t.Errorf("wifi.conf:\n%s", got)
	}
	if got := networks(admin.Delete(t, "/api/files/wifi/networks/office")); got != "School-5:in_use home:" {
		t.Errorf("got %s", got)
	}

	for route, status := range map[string]int{
		"DELETE /api/files/wifi/networks/office": 404, "GET /api/files/wifi/networks/office/text": 404,
		"POST /api/files/wifi/networks/office/use": 404, "GET /api/files/wifi/networks/..%2Fwifi/text": 400,
		"DELETE /api/files/wifi/networks/..%2F..%2Fwebquiz": 400,
	} {
		method, address, _ := strings.Cut(route, " ")
		if res := admin.Do(t, method, address, nil); res.Status != status || res.JSON(t)["error"] == nil {
			t.Errorf("%s: %d %s", route, res.Status, res.Body)
		}
	}
	res = admin.PostJSON(t, "/api/files/wifi/networks", map[string]any{"name": "home", "ssid": "x", "password": "12345678", "address": "automatic"})
	if res.Status != 400 || !strings.Contains(res.JSON(t)["error"].(string), "already") {
		t.Errorf("%d %s", res.Status, res.Body)
	}
	if log := readTestFile(t, ts.Server.LogFile()); strings.Contains(log, "secret") {
		t.Errorf("a password in the log:\n%s", log)
	}
}
