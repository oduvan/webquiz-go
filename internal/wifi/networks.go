package wifi

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// The saved networks of the device: the folder "wifi" next to wifi.conf, one
// file per network in the same format (home.conf, school.conf). The setup page
// of the device (wifi-setup-server.py) writes and lists the same files, so the
// rules for the names are the same here.
//
// When the device starts, it reads only wifi.conf. A saved network does
// nothing until Use puts it there.

// These texts are shown on the page as they are.
var (
	ErrName     = errors.New("The name must have from 1 to 64 characters: letters a-z, digits, dot, dash and underscore. It cannot start with a dot.")
	ErrNoFile   = errors.New("There is no saved network with this name")
	ErrExists   = errors.New("There is already a saved network with this name")
	ErrNoValues = errors.New("This saved network has no network name or no password")
)

// Files are the Wi-Fi files of a device.
type Files struct {
	Active string // wifi.conf, the file that the device reads when it starts
	Folder string // the folder of the saved networks
}

// FilesOf returns the files of the device with this wifi.conf.
func FilesOf(active string) Files {
	return Files{Active: active, Folder: filepath.Join(filepath.Dir(active), "wifi")}
}

// How a saved network and wifi.conf go together.
const (
	NotUsed = ""
	InUse   = "in_use"  // wifi.conf has the same settings
	Differs = "differs" // wifi.conf has this network, but another password or address
)

// Network is one saved network.
type Network struct {
	Name     string   `json:"name"`
	Use      string   `json:"use"` // NotUsed, InUse or Differs
	Settings Settings `json:"settings"`
}

const extension = ".conf"

// A name that starts with a dot is refused: macOS leaves such files ("._home.conf")
// on the card.
var networkName = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$`)

// Path returns the file of a saved network.
func (f Files) Path(name string) (string, error) {
	if !networkName.MatchString(name) {
		return "", ErrName
	}
	return filepath.Join(f.Folder, name+extension), nil
}

// existing returns the file of a saved network and its text.
func (f Files) existing(name string) (path, text string, err error) {
	path, err = f.Path(name)
	if err != nil {
		return "", "", err
	}
	if info, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) || err == nil && info.IsDir() {
		return "", "", ErrNoFile
	}
	text, err = readFile(path)
	return path, text, err
}

// names returns the names of the saved networks, sorted. No folder means no
// saved networks.
func (f Files) names() ([]string, error) {
	entries, err := os.ReadDir(f.Folder)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var names []string
	for _, entry := range entries {
		name, isConf := strings.CutSuffix(entry.Name(), extension)
		if isConf && !entry.IsDir() && networkName.MatchString(name) {
			names = append(names, name)
		}
	}
	return names, nil
}

// Networks returns the saved networks, sorted by name.
func (f Files) Networks() ([]Network, error) {
	activeText, err := readFile(f.Active)
	if err != nil {
		return nil, err
	}
	names, err := f.names()
	if err != nil {
		return nil, err
	}
	active := parse(activeText)
	networks := []Network{}
	for _, name := range names {
		_, text, err := f.existing(name)
		if errors.Is(err, ErrNoFile) {
			continue // deleted a moment ago
		}
		if err != nil {
			return nil, err
		}
		values := parse(text)
		network := Network{Name: name, Settings: settingsOf(values)}
		switch {
		case values["SSID"] == "" || values["SSID"] != active["SSID"]:
		case sameNetwork(values, active):
			network.Use = InUse
		default:
			network.Use = Differs
		}
		networks = append(networks, network)
	}
	return networks, nil
}

// NetworkText returns the text of a saved network, for the text view.
func (f Files) NetworkText(name string) (string, error) {
	_, text, err := f.existing(name)
	return text, err
}

// Add saves a new network. An empty name is made from the name of the Wi-Fi
// network. text, when it is not nil, is saved instead of the change.
func (f Files) Add(name string, change Change, text *string) (saved string, problems []string, err error) {
	if name = strings.TrimSpace(name); name == "" {
		ssid := change.SSID
		if text != nil {
			ssid = parse(normalize(*text))["SSID"]
		}
		if name, err = f.freeName(ssid); err != nil {
			return "", nil, err
		}
	}
	path, err := f.Path(name)
	if err != nil {
		return "", nil, err
	}
	if _, err := os.Stat(path); err == nil {
		return "", nil, ErrExists
	}
	problems, err = f.write(path, "# Saved Wi-Fi network: "+name+"\n", map[string]string{}, change, text)
	return name, problems, err
}

// Update changes a saved network. wifi.conf stays as it is.
func (f Files) Update(name string, change Change, text *string) (problems []string, err error) {
	path, old, err := f.existing(name)
	if err != nil {
		return nil, err
	}
	return f.write(path, old, parse(old), change, text)
}

// write saves the change (or the text) into the file of a saved network, which
// has the text old now.
func (f Files) write(path, old string, oldValues map[string]string, change Change, text *string) (problems []string, err error) {
	if err := os.MkdirAll(f.Folder, 0o755); err != nil {
		return nil, err
	}
	if text != nil {
		if parse(normalize(*text))["SSID"] == "" {
			return []string{"A saved network needs the name of the Wi-Fi network: SSID='name'."}, nil
		}
		return SaveText(path, *text)
	}
	if strings.TrimSpace(change.SSID) == "" {
		return []string{"Enter the name of the Wi-Fi network."}, nil
	}
	change.HotspotSSID = "" // the form of a saved network has no hotspot
	values, problems := change.values(oldValues)
	if len(problems) > 0 {
		return problems, nil
	}
	if err := f.addHotspot(values, oldValues); err != nil {
		return nil, err
	}
	return nil, replaceFile(path, merge(old, values))
}

// addHotspot puts the hotspot into the values of a network: the one of
// wifi.conf, or, when it has none, the one that the network has itself. The
// setup page does the same, and it copies a saved network into wifi.conf as it
// is: without these lines the device would lose its hotspot.
func (f Files) addHotspot(values, own map[string]string) error {
	text, err := readFile(f.Active)
	if err != nil {
		return err
	}
	from := parse(text)
	if from["HOTSPOT_SSID"] == "" {
		from = own
	}
	values["HOTSPOT_SSID"], values["HOTSPOT_PASSWORD"] = from["HOTSPOT_SSID"], from["HOTSPOT_PASSWORD"]
	return nil
}

// Delete deletes a saved network. wifi.conf stays as it is, also when it has
// this network.
func (f Files) Delete(name string) error {
	path, _, err := f.existing(name)
	if err != nil {
		return err
	}
	return os.Remove(path)
}

// Use puts a saved network into wifi.conf. The hotspot and the notes of
// wifi.conf stay. When the network that was there is not saved, it is saved
// first, so its password is not lost; kept is its name.
func (f Files) Use(name string) (kept string, err error) {
	_, text, err := f.existing(name)
	if err != nil {
		return "", err
	}
	own := parse(text)
	if own["SSID"] == "" || own["PASSWORD"] == "" {
		return "", ErrNoValues
	}
	activeText, err := readFile(f.Active)
	if err != nil {
		return "", err
	}
	if kept, err = f.keep(parse(activeText)); err != nil {
		return "", err
	}

	values := map[string]string{}
	for _, key := range networkKeys {
		values[key] = own[key]
	}
	if err := f.addHotspot(values, own); err != nil {
		return "", err
	}
	if activeText == "" {
		activeText = newFileHeader
	}
	return kept, replaceFile(f.Active, merge(savedNote.ReplaceAllString(activeText, ""), values))
}

// networkKeys are the settings of a network, without the hotspot.
var networkKeys = keys[:6]

// savedNote is the first line of a saved network. The setup page copies it
// into wifi.conf, where it would name the wrong network after a change.
var savedNote = regexp.MustCompile(`(?m)^# Saved Wi-Fi network:.*\n`)

// keep saves the network of wifi.conf (values), when no saved network has the
// same settings. It returns the name of the new file, or "".
func (f Files) keep(values map[string]string) (name string, err error) {
	if values["SSID"] == "" || values["PASSWORD"] == "" {
		return "", nil
	}
	names, err := f.names()
	if err != nil {
		return "", err
	}
	for _, name := range names {
		if _, text, err := f.existing(name); err == nil && sameNetwork(parse(text), values) {
			return "", nil
		}
	}
	if name, err = f.freeName(values["SSID"]); err != nil {
		return "", err
	}
	if err := os.MkdirAll(f.Folder, 0o755); err != nil {
		return "", err
	}
	path, err := f.Path(name)
	if err != nil {
		return "", err
	}
	return name, replaceFile(path, merge("# Saved Wi-Fi network: "+name+"\n", values))
}

// sameNetwork says whether the device would join the same network in the same
// way with both. The hotspot does not count.
func sameNetwork(a, b map[string]string) bool {
	return a["PASSWORD"] == b["PASSWORD"] && withoutHotspot(a) == withoutHotspot(b)
}

func withoutHotspot(values map[string]string) Settings {
	settings := settingsOf(values)
	settings.HotspotSSID, settings.HotspotPasswordSet = "", false
	if settings.Address == Automatic { // the device does not use them then
		settings.IP, settings.Gateway, settings.DNS, settings.Prefix = "", "", "", ""
	}
	return settings
}

var notInName = regexp.MustCompile(`[^A-Za-z0-9_]+`)

// freeName makes the name of a new file from the name of a Wi-Fi network:
// "School Wi-Fi" -> "School-Wi-Fi", then "School-Wi-Fi-2". A name with none of
// the allowed letters ("Школа") gives "network".
func (f Files) freeName(ssid string) (string, error) {
	base := strings.Trim(notInName.ReplaceAllString(ssid, "-"), "-")
	if len(base) > 32 {
		base = base[:32]
	}
	if base == "" {
		base = "network"
	}
	names, err := f.names()
	if err != nil {
		return "", err
	}
	taken := func(name string) bool { // the data partition does not see upper and lower case
		return slices.ContainsFunc(names, func(other string) bool { return strings.EqualFold(other, name) })
	}
	name := base
	for i := 2; taken(name); i++ {
		name = fmt.Sprintf("%s-%d", base, i)
	}
	return name, nil
}
