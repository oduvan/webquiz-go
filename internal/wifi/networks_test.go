package wifi

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// device makes the files of a device: "wifi.conf" and "wifi/<name>.conf".
func device(t *testing.T, files map[string]string) Files {
	t.Helper()
	dir := t.TempDir()
	for name, content := range files {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return FilesOf(filepath.Join(dir, "wifi.conf"))
}

func saved(t *testing.T, f Files, name string) string {
	t.Helper()
	return read(t, filepath.Join(f.Folder, name+".conf"))
}

// list describes the saved networks: "name:SSID:use".
func list(t *testing.T, f Files) []string {
	t.Helper()
	networks, err := f.Networks()
	if err != nil {
		t.Fatal(err)
	}
	out := []string{}
	for _, network := range networks {
		out = append(out, network.Name+":"+network.Settings.SSID+":"+network.Use)
	}
	return out
}

func TestNetworks(t *testing.T) {
	if got := list(t, device(t, nil)); len(got) != 0 {
		t.Errorf("a new device has %v", got)
	}
	f := device(t, map[string]string{
		"wifi.conf": "SSID=home\nPASSWORD=home-secret\nHOTSPOT_SSID=quiz\n",
		// As the setup page writes it: an automatic address has no address lines
		"wifi/home.conf":       "# Saved Wi-Fi network: home\nSSID=home\nPASSWORD='home-secret'\n",
		"wifi/home-fixed.conf": "SSID=home\nPASSWORD=home-secret\nIPADDR=10.0.0.5\nGATEWAY=10.0.0.1\nDNS=10.0.0.1\n",
		"wifi/school.conf":     "SSID=school\nPASSWORD=school-secret\n",
		"wifi/broken.conf":     "SSID\n",
		"wifi/._home.conf":     "macOS leaves this on the card",
		"wifi/notes.txt":       "SSID=notes\n",
		"wifi/with space.conf": "SSID=space\n",
	})
	want := []string{"broken::", "home-fixed:home:differs", "home:home:in_use", "school:school:"}
	got := list(t, f)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestAddNetwork(t *testing.T) {
	f := device(t, map[string]string{"wifi.conf": "SSID=home\nPASSWORD=home-secret\nHOTSPOT_SSID=quiz\nHOTSPOT_PASSWORD=hotspot-secret\n"})
	school := Change{SSID: "School Wi-Fi", Password: "school-secret", Address: Automatic}

	// The folder is made, the name comes from the network, and the hotspot of
	// the device goes along, as on the setup page
	name, problems, err := f.Add("", school, nil)
	if name != "School-Wi-Fi" || err != nil || len(problems) > 0 {
		t.Fatalf("%q, problems %v, error %v", name, problems, err)
	}
	want := "# Saved Wi-Fi network: School-Wi-Fi\nSSID='School Wi-Fi'\nPASSWORD='school-secret'\nHOTSPOT_SSID='quiz'\nHOTSPOT_PASSWORD='hotspot-secret'\n"
	if got := saved(t, f, name); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
	for _, c := range []struct{ ssid, want string }{{"school wi-fi", "school-wi-fi-2"}, {"Школа", "network"}, {"../../etc", "etc"}} {
		if name, _, err := f.Add("", Change{SSID: c.ssid, Password: "school-secret", Address: Automatic}, nil); name != c.want || err != nil {
			t.Errorf("%s: %q, error %v", c.ssid, name, err)
		}
	}

	if _, _, err := f.Add("etc", school, nil); !errors.Is(err, ErrExists) {
		t.Errorf("a second network with the same name: %v", err)
	}
	for _, name := range []string{"../wifi", "a/b", "a b", ".hidden", "Школа", strings.Repeat("a", 65)} {
		if _, _, err := f.Add(name, school, nil); !errors.Is(err, ErrName) {
			t.Errorf("the name %q: %v", name, err)
		}
	}
	for _, change := range []Change{{Address: Automatic}, {SSID: "new", Address: Automatic}} {
		if _, problems, err := f.Add("new", change, nil); len(problems) != 1 || err != nil {
			t.Errorf("%+v: problems %v, error %v", change, problems, err)
		}
	}

	text := "SSID='by hand'\nPASSWORD='hand-secret'\n"
	if name, problems, err := f.Add("", Change{}, &text); name != "by-hand" || len(problems) > 0 || err != nil || saved(t, f, name) != text {
		t.Errorf("%q, problems %v, error %v", name, problems, err)
	}
	for _, text := range []string{"# nothing\n", "SSID=$(reboot)\n"} {
		if _, problems, err := f.Add("bad", Change{}, &text); len(problems) != 1 || err != nil {
			t.Errorf("%q: problems %v, error %v", text, problems, err)
		}
	}
	if got := list(t, f); slices.ContainsFunc(got, func(s string) bool { return strings.HasPrefix(s, "bad") || strings.HasPrefix(s, "new") }) {
		t.Errorf("refused networks were saved: %v", got)
	}
}

func TestUpdateNetwork(t *testing.T) {
	const active = "SSID=school\nPASSWORD=school-secret\n"
	f := device(t, map[string]string{
		"wifi.conf":        active,
		"wifi/school.conf": "# room 5\nSSID=school\nPASSWORD=school-secret\nHOTSPOT_SSID=own\n",
	})
	// An empty password keeps the saved one
	problems, err := f.Update("school", Change{SSID: "school", Address: Fixed, IP: "10.0.0.5", Gateway: "10.0.0.1", DNS: "10.0.0.1"}, nil)
	if err != nil || len(problems) > 0 {
		t.Fatalf("problems %v, error %v", problems, err)
	}
	want := "# room 5\nSSID='school'\nPASSWORD='school-secret'\nHOTSPOT_SSID='own'\nIPADDR='10.0.0.5'\nGATEWAY='10.0.0.1'\nDNS='10.0.0.1'\nIPPREFIX='24'\n"
	if got := saved(t, f, "school"); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
	if got := read(t, f.Active); got != active {
		t.Errorf("wifi.conf changed:\n%s", got)
	}
	if got := list(t, f); !slices.Equal(got, []string{"school:school:differs"}) {
		t.Errorf("%v", got)
	}
	text := "SSID=other\n"
	if problems, err := f.Update("school", Change{}, &text); err != nil || len(problems) > 0 || saved(t, f, "school") != text {
		t.Errorf("problems %v, error %v", problems, err)
	}
	if _, err := f.Update("nobody", Change{SSID: "a", Password: "12345678", Address: Automatic}, nil); !errors.Is(err, ErrNoFile) {
		t.Errorf("an unknown network: %v", err)
	}
}

func TestUseNetwork(t *testing.T) {
	files := map[string]string{
		"wifi.conf":        "# Saved Wi-Fi network: home\n# my notes\nSSID=home\nPASSWORD=home-secret\nIPADDR=10.0.0.5\nGATEWAY=10.0.0.1\nDNS=10.0.0.1\nHOTSPOT_SSID=quiz\nHOTSPOT_PASSWORD=hotspot-secret\nIFACE=wlan1\n",
		"wifi/school.conf": "SSID=school\nPASSWORD=school-secret\nHOTSPOT_SSID=old\n",
		"wifi/empty.conf":  "SSID=empty\n",
	}
	f := device(t, files)
	kept, err := f.Use("school")
	if err != nil || kept != "home" {
		t.Fatalf("kept %q, error %v", kept, err)
	}
	// The hotspot, the notes and the lines this package does not know stay
	want := "# my notes\nSSID='school'\nPASSWORD='school-secret'\nHOTSPOT_SSID='quiz'\nHOTSPOT_PASSWORD='hotspot-secret'\nIFACE=wlan1\n"
	if got := read(t, f.Active); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
	// The old network was not saved before, so its password would be lost
	want = "# Saved Wi-Fi network: home\nSSID='home'\nPASSWORD='home-secret'\nIPADDR='10.0.0.5'\nGATEWAY='10.0.0.1'\nDNS='10.0.0.1'\nHOTSPOT_SSID='quiz'\nHOTSPOT_PASSWORD='hotspot-secret'\n"
	if got := saved(t, f, "home"); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
	// Now both are saved: there and back makes no more files
	for _, name := range []string{"home", "school", "home"} {
		if kept, err := f.Use(name); err != nil || kept != "" {
			t.Errorf("%s: kept %q, error %v", name, kept, err)
		}
	}
	if got := list(t, f); !slices.Equal(got, []string{"empty:empty:", "home:home:in_use", "school:school:"}) {
		t.Errorf("%v", got)
	}

	before := read(t, f.Active)
	for name, want := range map[string]error{"empty": ErrNoValues, "nobody": ErrNoFile, "../wifi": ErrName} {
		if _, err := f.Use(name); !errors.Is(err, want) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if read(t, f.Active) != before {
		t.Error("a refused network changed wifi.conf")
	}
}

func TestUseNetworkOnANewDevice(t *testing.T) {
	f := device(t, map[string]string{"wifi/school.conf": "SSID=school\nPASSWORD=school-secret\nHOTSPOT_SSID=quiz\n"})
	if kept, err := f.Use("school"); err != nil || kept != "" {
		t.Fatalf("kept %q, error %v", kept, err)
	}
	if got := read(t, f.Active); !strings.HasSuffix(got, "\nSSID='school'\nPASSWORD='school-secret'\nHOTSPOT_SSID='quiz'\n") {
		t.Errorf("got:\n%s", got)
	}
}

func TestDeleteNetwork(t *testing.T) {
	f := device(t, map[string]string{"wifi.conf": "SSID=home\n", "wifi/home.conf": "SSID=home\n"})
	if err := f.Delete("../wifi"); !errors.Is(err, ErrName) {
		t.Errorf("%v", err)
	}
	if err := f.Delete("home"); err != nil {
		t.Error(err)
	}
	if err := f.Delete("home"); !errors.Is(err, ErrNoFile) {
		t.Errorf("%v", err)
	}
	if got := list(t, f); len(got) != 0 || read(t, f.Active) != "SSID=home\n" {
		t.Errorf("%v, wifi.conf %q", got, read(t, f.Active))
	}
}
