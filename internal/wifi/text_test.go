package wifi

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestTextOfANewDevice(t *testing.T) {
	text, err := Text(filepath.Join(t.TempDir(), "wifi.conf"))
	if err != nil || !strings.HasSuffix(text, "\nSSID=''\nPASSWORD=''\n") {
		t.Errorf("%q, error %v", text, err)
	}
}

func TestSaveTextAsItIs(t *testing.T) {
	path := write(t, "SSID=old\n")
	text := "\ufeff# hall, second floor\r\n\r\nexport SSID=\"School\"   # the big one\r\nPASSWORD='it'\\''s $5 `a`'\r\nIPADDR=192.168.1.50"
	problems, err := SaveText(path, text)
	if err != nil || len(problems) > 0 {
		t.Fatalf("problems %v, error %v", problems, err)
	}
	want := "# hall, second floor\n\nexport SSID=\"School\"   # the big one\nPASSWORD='it'\\''s $5 `a`'\nIPADDR=192.168.1.50\n"
	if got := read(t, path); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
	if got := load(t, path); got.SSID != "School" || !got.PasswordSet {
		t.Errorf("%+v", got)
	}
}

func TestSaveTextNamesTheLine(t *testing.T) {
	const file = "SSID=old\nIFACE=wlan1\n"
	path := write(t, file)
	problems, err := SaveText(path, "# note\nSSID = 'a'\nPASSWORD='open\nIFACE=wlan0\nDNS=$HOME\n")
	want := []string{
		`Line 2: write a setting as NAME='value', without spaces around "=", or start the line with # for a note.`,
		"Line 3: a quote is not closed.",
		"Line 4: there is no setting IFACE. The settings are SSID, PASSWORD, IPADDR, GATEWAY, DNS, IPPREFIX, HOTSPOT_SSID, HOTSPOT_PASSWORD.",
		"Line 5: put the value in single quotes: NAME='value'.",
	}
	if err != nil || !slices.Equal(problems, want) {
		t.Errorf("problems %q, error %v", problems, err)
	}
	if read(t, path) != file {
		t.Error("a refused save changed the file")
	}
	// A line that somebody wrote on the SD card may stay, but not change
	if problems, err := SaveText(path, "IFACE=wlan1\nSSID='new'\n"); err != nil || len(problems) > 0 {
		t.Errorf("problems %q, error %v", problems, err)
	}
}

// The device runs the file as a shell script with root rights: whatever text
// is accepted may only set values, and the shell reads them as this package does.
func TestAcceptedTextIsSafeInAShell(t *testing.T) {
	sh, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("no bash on this computer")
	}
	refused := []string{
		"touch pwned", "SSID=a touch pwned", "SSID= touch pwned", "SSID=a; touch pwned", "SSID=a;touch pwned", "SSID=a&touch pwned", "SSID=a|touch pwned",
		"SSID=$(touch pwned)", "SSID=`touch pwned`", "SSID=\"$(touch pwned)\"", "SSID=\"`touch pwned`\"", "SSID=$'a'", "SSID=\"$HOME\"", "SSID=~",
		"SSID=<(touch pwned)", "SSID=a>pwned", "SSID=(a b)", "SSID+=a", "SSID[$(touch pwned)]=a", "SSID='a'\"$(touch pwned)\"", "SSID='a\ntouch pwned\n'", "SSID=a\\\ntouch pwned",
		"export SSID=a PATH=.", "PATH=.", "WEBQUIZ_BIN=./pwned", "BASH_ENV=x", "if true; then", "SSID=a\x00b", "SSID='a\rb'", "SSID=\"a\\\"", ". ./other", "SSID='a' 'b'", "# note\\\ntouch pwned",
	}
	for _, text := range refused {
		if problems := checkText(normalize(text), ""); len(problems) == 0 {
			t.Errorf("%q was accepted", text)
		}
	}
	accepted := []string{
		"SSID=school", "SSID='a b'", `SSID="a \"b\" \$c \x"`, `SSID=a\ b\$c`, "SSID='$(touch pwned)'", "SSID='`touch pwned`'", "SSID=a#b", "SSID=a # b $(touch pwned)", "SSID=",
		`SSID='it'\''s'`, `SSID='it'"'"'s'`, "SSID=\"a;b&c|d<e>(f)~\"", "\t export SSID=Школа", "# $(touch pwned) `touch pwned`", "SSID=a*b?[c]{d,e}!", "SSID=a:b=c",
	}
	for _, text := range accepted {
		if problems := checkText(normalize(text), ""); len(problems) > 0 {
			t.Errorf("%q was refused: %v", text, problems)
			continue
		}
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "wifi.conf"), []byte(normalize(text)), 0o644); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(sh, "-c", `. ./wifi.conf; printf %s "${SSID:-}"`)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if want := parse(normalize(text))["SSID"]; err != nil || string(out) != want {
			t.Errorf("%q: the shell read %q, this package %q (%v)", text, out, want, err)
		}
		if entries, _ := os.ReadDir(dir); len(entries) != 1 {
			t.Errorf("%q ran a command: %v", text, entries)
		}
	}
}
