package wifi

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func write(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "wifi.conf")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func read(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func load(t *testing.T, path string) Settings {
	t.Helper()
	settings, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	return settings
}

// save fails the test when the change is refused.
func save(t *testing.T, path string, change Change) Settings {
	t.Helper()
	settings, problems, err := Save(path, change)
	if err != nil || len(problems) > 0 {
		t.Fatalf("problems %v, error %v", problems, err)
	}
	return settings
}

func TestLoadWithoutAFile(t *testing.T) {
	got := load(t, filepath.Join(t.TempDir(), "wifi.conf"))
	if want := (Settings{Address: Automatic}); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestLoad(t *testing.T) {
	cases := []struct {
		name, file string
		want       Settings
	}{
		{"double quotes, as in wifi.conf.example", "# note\nSSID=\"School Wi-Fi\"\nPASSWORD=\"secret123\"\n",
			Settings{SSID: "School Wi-Fi", PasswordSet: true, Address: Automatic}},
		{"single quotes, as the setup page writes", "SSID='it'\"'\"'s'\nPASSWORD='secret123'\n",
			Settings{SSID: "it's", PasswordSet: true, Address: Automatic}},
		{"no quotes, export, a comment after the value", "export SSID=school # the hall\n",
			Settings{SSID: "school", Address: Automatic}},
		{"the last value counts", "SSID=one\nSSID=two\n", Settings{SSID: "two", Address: Automatic}},
		{"Windows line ends and a byte order mark", "\ufeffSSID=\"school\"\r\nPASSWORD=secret123\r\n",
			Settings{SSID: "school", PasswordSet: true, Address: Automatic}},
		{"commented lines do not count", "#SSID=\"YourHomeNetwork\"\n", Settings{Address: Automatic}},
		{"fixed address", "SSID=a\nPASSWORD=secret123\nIPADDR=\"192.168.1.50\"\nGATEWAY=192.168.1.1\nDNS=8.8.8.8\nIPPREFIX=16\n",
			Settings{SSID: "a", PasswordSet: true, Address: Fixed, IP: "192.168.1.50", Gateway: "192.168.1.1", DNS: "8.8.8.8", Prefix: "16"}},
		{"no prefix means 24", "IPADDR=192.168.1.50\nGATEWAY=192.168.1.1\nDNS=8.8.8.8\n",
			Settings{Address: Fixed, IP: "192.168.1.50", Gateway: "192.168.1.1", DNS: "8.8.8.8", Prefix: "24"}},
		// The device needs all three values; without them it asks the router.
		// The address of the old guide had its prefix in it.
		{"part of a fixed address is automatic", "IPADDR=\"192.168.0.150/24\"\n",
			Settings{Address: Automatic, IP: "192.168.0.150", Prefix: "24"}},
		{"hotspot", "HOTSPOT_SSID=\"quiz\"\nHOTSPOT_PASSWORD=\"hotspot-pass\"\n",
			Settings{Address: Automatic, HotspotSSID: "quiz", HotspotPasswordSet: true}},
	}
	for _, c := range cases {
		if got := load(t, write(t, c.file)); got != c.want {
			t.Errorf("%s:\n got %+v\nwant %+v", c.name, got, c.want)
		}
	}
}

func TestSaveNewFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "wifi.conf")
	got := save(t, path, Change{SSID: " School ", Password: "secret123", Address: Automatic})
	if want := (Settings{SSID: "School", PasswordSet: true, Address: Automatic}); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
	text := read(t, path)
	if !strings.HasPrefix(text, "# ") || !strings.HasSuffix(text, "\nSSID='School'\nPASSWORD='secret123'\n") {
		t.Errorf("file:\n%s", text)
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 1 {
		t.Errorf("files left behind: %v", entries)
	}
}

// Comments and settings this package does not know stay where they are.
func TestSaveKeepsTheRestOfTheFile(t *testing.T) {
	path := write(t, "# my notes\r\nSSID=\"old\"\r\nPASSWORD=\"old-secret\"\r\nIPADDR=10.0.0.5\r\nGATEWAY=10.0.0.1\r\nDNS=10.0.0.1\r\n\r\nIFACE=wlan1\r\nSSID=older")
	save(t, path, Change{SSID: "new", Password: "new-secret", Address: Automatic, HotspotSSID: "quiz", HotspotOpen: true})
	want := "# my notes\nSSID='new'\nPASSWORD='new-secret'\n\nIFACE=wlan1\nHOTSPOT_SSID='quiz'\n"
	if got := read(t, path); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
}

func TestSavePasswords(t *testing.T) {
	const file = "SSID=home\nPASSWORD=secret123\nHOTSPOT_SSID=quiz\nHOTSPOT_PASSWORD=hotspot-pass\n"

	t.Run("an empty password keeps the saved one", func(t *testing.T) {
		path := write(t, file)
		save(t, path, Change{SSID: "home", Address: Automatic, HotspotSSID: "renamed"})
		if text := read(t, path); !strings.Contains(text, "PASSWORD='secret123'\n") || !strings.Contains(text, "HOTSPOT_PASSWORD='hotspot-pass'\n") {
			t.Errorf("file:\n%s", text)
		}
	})
	// The saved password belongs to the old network.
	t.Run("another network needs its own password", func(t *testing.T) {
		path := write(t, file)
		_, problems, err := Save(path, Change{SSID: "school", Address: Automatic})
		if err != nil || !slices.Equal(problems, []string{"Enter the password of the Wi-Fi network."}) {
			t.Errorf("problems %v, error %v", problems, err)
		}
		if read(t, path) != file {
			t.Error("a refused save changed the file")
		}
	})
	t.Run("an open hotspot has no password", func(t *testing.T) {
		path := write(t, file)
		got := save(t, path, Change{SSID: "home", Address: Automatic, HotspotSSID: "quiz", HotspotOpen: true})
		if got.HotspotPasswordSet || strings.Contains(read(t, path), "HOTSPOT_PASSWORD") {
			t.Errorf("%+v, file:\n%s", got, read(t, path))
		}
	})
	t.Run("only a hotspot", func(t *testing.T) {
		path := write(t, file)
		save(t, path, Change{Address: Automatic, HotspotSSID: "quiz"})
		if got := read(t, path); got != "HOTSPOT_SSID='quiz'\nHOTSPOT_PASSWORD='hotspot-pass'\n" {
			t.Errorf("file:\n%s", got)
		}
	})
	t.Run("no hotspot", func(t *testing.T) {
		path := write(t, file)
		save(t, path, Change{SSID: "home", Address: Automatic})
		if got := read(t, path); got != "SSID='home'\nPASSWORD='secret123'\n" {
			t.Errorf("file:\n%s", got)
		}
	})
}

func TestSaveFixedAddress(t *testing.T) {
	path := write(t, "SSID=home\nPASSWORD=secret123\n")
	got := save(t, path, Change{SSID: "home", Address: Fixed, IP: "192.168.1.50", Gateway: "192.168.1.1", DNS: "8.8.8.8 1.1.1.1"})
	want := Settings{SSID: "home", PasswordSet: true, Address: Fixed, IP: "192.168.1.50", Gateway: "192.168.1.1", DNS: "8.8.8.8,1.1.1.1", Prefix: "24"}
	if got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestSaveRefusesBadValues(t *testing.T) {
	fixed := func(ip, gateway, dns, prefix string) Change {
		return Change{SSID: "a", Password: "secret123", Address: Fixed, IP: ip, Gateway: gateway, DNS: dns, Prefix: prefix}
	}
	cases := []struct {
		name   string
		change Change
		want   []string
	}{
		{"nothing at all", Change{Address: Automatic}, []string{"Enter a Wi-Fi network, a hotspot name, or both."}},
		{"long name", Change{SSID: strings.Repeat("ї", 17), Password: "secret123", Address: Automatic},
			[]string{"The name of the Wi-Fi network is too long: at most 32 bytes (a Cyrillic letter takes 2)."}},
		{"line break", Change{SSID: "a\nreboot", Password: "secret123", Address: Automatic},
			[]string{"The name of the Wi-Fi network has a character that is not allowed."}},
		{"short password", Change{SSID: "a", Password: "1234567", Address: Automatic},
			[]string{"The password of the Wi-Fi network must have from 8 to 63 characters."}},
		{"hotspot without a password", Change{Address: Automatic, HotspotSSID: "quiz"},
			[]string{"Enter the password of the hotspot, or choose an open hotspot."}},
		{"short hotspot password", Change{Address: Automatic, HotspotSSID: "quiz", HotspotPassword: "short"},
			[]string{"The password of the hotspot must have from 8 to 63 characters."}},
		{"unknown address setting", Change{SSID: "a", Password: "secret123", Address: "other"},
			[]string{"The address must be automatic or fixed."}},
		{"empty fixed address", fixed("", "", "", ""), []string{
			"The IP address must look like 192.168.1.50.",
			"The router address must look like 192.168.1.1.",
			"The DNS server must look like 8.8.8.8.",
		}},
		{"wrong numbers", fixed("192.168.1.500", "192.168.1", "dns", "33"), []string{
			"The IP address must look like 192.168.1.50.",
			"The router address must look like 192.168.1.1.",
			"The DNS server must look like 8.8.8.8.",
			"The prefix length must be a number from 1 to 30.",
		}},
		{"router in another network", fixed("192.168.1.50", "192.168.0.1", "8.8.8.8", "24"),
			[]string{"The router address must be in the same network as the IP address."}},
		{"address of the router itself", fixed("192.168.1.1", "192.168.1.1", "8.8.8.8", "24"),
			[]string{"The IP address and the router address must be different."}},
	}
	for _, c := range cases {
		path := filepath.Join(t.TempDir(), "wifi.conf")
		_, problems, err := Save(path, c.change)
		if err != nil || !slices.Equal(problems, c.want) {
			t.Errorf("%s: problems %q, error %v, want %q", c.name, problems, err, c.want)
		}
		if _, err := os.Stat(path); err == nil {
			t.Errorf("%s: a refused save made the file", c.name)
		}
	}
}

// The device runs the file as a shell script with root rights, so no value
// may ever do more than set its variable.
func TestSavedFileIsSafeInAShell(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh on this computer")
	}
	for _, value := range []string{"it's $HOME", "`touch pwned`", "$(touch pwned)", `a"b\c'; touch pwned; '`, "  x #y  z", "Школа №5"} {
		dir := t.TempDir()
		path := filepath.Join(dir, "wifi.conf")
		save(t, path, Change{SSID: value, Password: value + "12345678", Address: Automatic, HotspotSSID: value, HotspotPassword: value + "12345678"})

		cmd := exec.Command(sh, "-c", `. ./wifi.conf; printf '%s|%s|%s|%s' "$SSID" "$PASSWORD" "$HOTSPOT_SSID" "$HOTSPOT_PASSWORD"`)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		name := strings.TrimSpace(value)
		password := strings.TrimSpace(value + "12345678")
		if want := strings.Join([]string{name, password, name, password}, "|"); err != nil || string(out) != want {
			t.Errorf("%q: the shell read %q (%v)", value, out, err)
		}
		if entries, _ := os.ReadDir(dir); len(entries) != 1 {
			t.Errorf("%q ran a command: %v", value, entries)
		}
		if got := load(t, path); got.SSID != name || got.HotspotSSID != name {
			t.Errorf("%q: read back as %+v", value, got)
		}
	}
}
