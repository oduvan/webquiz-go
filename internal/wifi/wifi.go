// Package wifi reads and changes wifi.conf, the Wi-Fi settings of a Raspberry
// Pi with the ready-made image (https://github.com/oduvan/webquiz-ansible).
//
// The device reads the file once, when it starts (start-hotspot.sh): it joins
// the network SSID, and when that fails, or when there is no SSID, it makes
// its own network HOTSPOT_SSID. This package only changes the file. It never
// touches the network itself.
//
// The device runs the file as a shell script with root rights. So every value
// that Save writes is checked and put in single quotes, and the file manager
// has a form for these settings and no text editor.
package wifi

import (
	"errors"
	"io/fs"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The two ways the device can get its address in a Wi-Fi network.
const (
	Automatic = "automatic" // the router gives it (DHCP)
	Fixed     = "fixed"     // IP, Gateway, DNS and Prefix
)

// defaultPrefix is what the device uses when the file has no IPPREFIX.
const defaultPrefix = "24"

// Settings are the values of the file without the passwords, which never
// leave the device.
type Settings struct {
	SSID               string `json:"ssid"`
	PasswordSet        bool   `json:"password_set"`
	Address            string `json:"address"` // Automatic or Fixed
	IP                 string `json:"ip"`
	Gateway            string `json:"gateway"`
	DNS                string `json:"dns"`
	Prefix             string `json:"prefix"`
	HotspotSSID        string `json:"hotspot_ssid"`
	HotspotPasswordSet bool   `json:"hotspot_password_set"`
}

// Change is what the form sends. An empty SSID means no Wi-Fi network, an
// empty HotspotSSID no hotspot. An empty password keeps the saved one; for
// the Wi-Fi network only while SSID stays the same.
type Change struct {
	SSID            string `json:"ssid"`
	Password        string `json:"password"`
	Address         string `json:"address"`
	IP              string `json:"ip"`
	Gateway         string `json:"gateway"`
	DNS             string `json:"dns"` // one address, or several with commas or spaces
	Prefix          string `json:"prefix"`
	HotspotSSID     string `json:"hotspot_ssid"`
	HotspotPassword string `json:"hotspot_password"`
	HotspotOpen     bool   `json:"hotspot_open"` // a hotspot without a password
}

// keys are the settings of the file that Save manages, in the order in which
// it adds them.
var keys = []string{"SSID", "PASSWORD", "IPADDR", "GATEWAY", "DNS", "IPPREFIX", "HOTSPOT_SSID", "HOTSPOT_PASSWORD"}

const newFileHeader = `# Wi-Fi settings of this Raspberry Pi, read when it starts.
# Written by the WebQuiz file manager. wifi.conf.example explains the format.
`

// Load reads the settings. A missing file has no settings and is no error.
func Load(path string) (Settings, error) {
	text, err := readFile(path)
	if err != nil {
		return Settings{}, err
	}
	return settingsOf(parse(text)), nil
}

// Save checks the change and writes it into the file. Comments and lines it
// does not know stay as they are. When problems is not empty, the file was
// not changed; the texts are for the person who filled in the form.
func Save(path string, change Change) (saved Settings, problems []string, err error) {
	text, err := readFile(path)
	if err != nil {
		return Settings{}, nil, err
	}
	values, problems := change.values(parse(text))
	if len(problems) > 0 {
		return Settings{}, problems, nil
	}
	if text == "" {
		text = newFileHeader
	}
	if err := replaceFile(path, merge(text, values)); err != nil {
		return Settings{}, nil, err
	}
	return settingsOf(values), nil, nil
}

// readFile returns the text of the file with Unix line ends and without a
// byte order mark: a file edited on Windows may have both, and the shell of
// the device would take them as part of the values. A missing file is "".
func readFile(path string) (string, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	text := strings.TrimPrefix(string(data), "\ufeff")
	return strings.ReplaceAll(text, "\r\n", "\n"), nil
}

// replaceFile writes the new file next to the old one and then swaps them, so
// a power cut never leaves half a file. The new file is readable by its owner
// only (the data partition of the device has no file permissions).
//
// People restart the device by pulling the plug, often right after they save.
// So the folder is written to the card too, not only the file.
func replaceFile(path, text string) error {
	file, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name()) // does nothing after the rename
	_, err = file.WriteString(text)
	if err = errors.Join(err, file.Sync(), file.Close()); err != nil {
		return err
	}
	if err := os.Rename(file.Name(), path); err != nil {
		return err
	}
	if dir, err := os.Open(filepath.Dir(path)); err == nil {
		_ = dir.Sync() // not every system can do this; the file is in place anyway
		_ = dir.Close()
	}
	return nil
}

// assignment is a line that sets a variable: KEY=value or export KEY=value.
var assignment = regexp.MustCompile(`^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$`)

// managedKey is the setting of this package that a line sets, or "".
func managedKey(line string) (key, raw string) {
	match := assignment.FindStringSubmatch(line)
	if match == nil || !slices.Contains(keys, match[1]) {
		return "", ""
	}
	return match[1], match[2]
}

// parse returns the settings of the file. The last line of a key counts, as
// in the shell.
func parse(text string) map[string]string {
	values := map[string]string{}
	for line := range strings.Lines(text) {
		if key, raw := managedKey(strings.TrimSuffix(line, "\n")); key != "" {
			values[key] = unquote(raw)
		}
	}
	return values
}

// unquote reads a shell value up to the first space outside quotes. "$" and
// backticks stay as they are written: nothing is ever run here.
func unquote(raw string) string {
	var value strings.Builder
	var quote rune // the open quote, or 0
	escaped := false
	for _, r := range raw {
		switch {
		case escaped:
			// Inside double quotes a backslash only hides these characters.
			if quote == '"' && !strings.ContainsRune("\"\\$`", r) {
				value.WriteRune('\\')
			}
			value.WriteRune(r)
			escaped = false
		case r == '\\' && quote != '\'':
			escaped = true
		case quote != 0 && r == quote:
			quote = 0
		case quote == 0 && (r == '"' || r == '\''):
			quote = r
		case quote == 0 && (r == ' ' || r == '\t' || r == ';'):
			return value.String()
		default:
			value.WriteRune(r)
		}
	}
	return value.String()
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", `'\''`) + "'"
}

// merge puts the values into the text: a key that the file has stays in its
// place, a key without a value goes away, and new keys go to the end.
func merge(text string, values map[string]string) string {
	var out strings.Builder
	written := map[string]bool{}
	setting := func(key string) {
		if values[key] != "" && !written[key] {
			out.WriteString(key + "=" + shellQuote(values[key]) + "\n")
			written[key] = true
		}
	}
	for line := range strings.Lines(text) {
		line = strings.TrimSuffix(line, "\n")
		if key, _ := managedKey(line); key != "" {
			setting(key)
			continue
		}
		out.WriteString(line + "\n")
	}
	for _, key := range keys {
		setting(key)
	}
	return out.String()
}

// settingsOf reads the values the way start-hotspot.sh does: an address is
// fixed only when the file has all of IPADDR, GATEWAY and DNS.
func settingsOf(values map[string]string) Settings {
	settings := Settings{
		SSID:               values["SSID"],
		PasswordSet:        values["PASSWORD"] != "",
		Address:            Automatic,
		IP:                 values["IPADDR"],
		Gateway:            values["GATEWAY"],
		DNS:                values["DNS"],
		Prefix:             values["IPPREFIX"],
		HotspotSSID:        values["HOTSPOT_SSID"],
		HotspotPasswordSet: values["HOTSPOT_PASSWORD"] != "",
	}
	if settings.IP != "" && settings.Gateway != "" && settings.DNS != "" {
		settings.Address = Fixed
		if settings.Prefix == "" {
			settings.Prefix = defaultPrefix
		}
	}
	// The old guide wrote the prefix into the address: 192.168.0.150/24.
	if ip, prefix, found := strings.Cut(settings.IP, "/"); found {
		settings.IP, settings.Prefix = ip, prefix
	}
	return settings
}

// values checks the change and returns the new values of the file, or the
// problems with it. old are the values the file has now.
func (c Change) values(old map[string]string) (values map[string]string, problems []string) {
	values = map[string]string{}
	add := func(text string) { problems = append(problems, text) }

	ssid, hotspot := strings.TrimSpace(c.SSID), strings.TrimSpace(c.HotspotSSID)
	if ssid == "" && hotspot == "" {
		add("Enter a Wi-Fi network, a hotspot name, or both.")
		return nil, problems
	}

	if ssid != "" {
		password := strings.TrimSpace(c.Password)
		if problem := checkName("Wi-Fi network", ssid); problem != "" {
			add(problem)
		}
		switch {
		case password != "":
			if problem := checkPassword("Wi-Fi network", password); problem != "" {
				add(problem)
			}
		case ssid == old["SSID"] && old["PASSWORD"] != "":
			password = old["PASSWORD"]
		default:
			add("Enter the password of the Wi-Fi network.")
		}
		values["SSID"], values["PASSWORD"] = ssid, password

		switch c.Address {
		case Automatic:
		case Fixed:
			problems = append(problems, c.fixedAddress(values)...)
		default:
			add("The address must be automatic or fixed.")
		}
	}

	if hotspot != "" {
		password := strings.TrimSpace(c.HotspotPassword)
		if problem := checkName("hotspot", hotspot); problem != "" {
			add(problem)
		}
		switch {
		case c.HotspotOpen:
			password = ""
		case password != "":
			if problem := checkPassword("hotspot", password); problem != "" {
				add(problem)
			}
		case old["HOTSPOT_PASSWORD"] != "":
			password = old["HOTSPOT_PASSWORD"]
		default:
			add("Enter the password of the hotspot, or choose an open hotspot.")
		}
		values["HOTSPOT_SSID"], values["HOTSPOT_PASSWORD"] = hotspot, password
	}
	return values, problems
}

// fixedAddress checks the four values of a fixed address and puts them into
// values.
func (c Change) fixedAddress(values map[string]string) (problems []string) {
	add := func(text string) { problems = append(problems, text) }

	ip, ipOK := parseIPv4(c.IP)
	if !ipOK {
		add("The IP address must look like 192.168.1.50.")
	}
	gateway, gatewayOK := parseIPv4(c.Gateway)
	if !gatewayOK {
		add("The router address must look like 192.168.1.1.")
	}
	servers := strings.FieldsFunc(c.DNS, func(r rune) bool { return r == ',' || unicode.IsSpace(r) })
	if len(servers) == 0 || slices.ContainsFunc(servers, func(text string) bool { _, ok := parseIPv4(text); return !ok }) {
		add("The DNS server must look like 8.8.8.8.")
	}
	prefix := strings.TrimSpace(c.Prefix)
	if prefix == "" {
		prefix = defaultPrefix
	}
	bits, err := strconv.Atoi(prefix)
	if err != nil || bits < 1 || bits > 30 {
		add("The prefix length must be a number from 1 to 30.")
	}
	if len(problems) > 0 {
		return problems
	}
	if ip == gateway {
		add("The IP address and the router address must be different.")
	} else if !netip.PrefixFrom(ip, bits).Contains(gateway) {
		add("The router address must be in the same network as the IP address.")
	}
	values["IPADDR"], values["GATEWAY"] = ip.String(), gateway.String()
	values["DNS"], values["IPPREFIX"] = strings.Join(servers, ","), strconv.Itoa(bits)
	return problems
}

func parseIPv4(text string) (netip.Addr, bool) {
	addr, err := netip.ParseAddr(strings.TrimSpace(text))
	return addr, err == nil && addr.Is4()
}

// checkName checks the name of a network (what says whose it is).
func checkName(what, name string) string {
	switch {
	case !printable(name):
		return "The name of the " + what + " has a character that is not allowed."
	case len(name) > 32: // the Wi-Fi standard counts bytes
		return "The name of the " + what + " is too long: at most 32 bytes (a Cyrillic letter takes 2)."
	}
	return ""
}

// checkPassword checks a WPA password.
func checkPassword(what, password string) string {
	switch {
	case !printable(password):
		return "The password of the " + what + " has a character that is not allowed."
	case utf8.RuneCountInString(password) < 8 || len(password) > 63:
		return "The password of the " + what + " must have from 8 to 63 characters."
	}
	return ""
}

// printable refuses line breaks and other control characters, and bytes that
// are no text.
func printable(text string) bool {
	return utf8.ValidString(text) && !strings.ContainsFunc(text, unicode.IsControl)
}
