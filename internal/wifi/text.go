package wifi

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The text view of the file manager: the file as it is, with the passwords.
//
// The device runs the file as a shell script with root rights, so a text is
// saved only when it can do nothing but set the values of this package. A
// variable such as PATH or WEBQUIZ_BIN would be enough to run another program,
// so other names are refused too. Lines that the file had before are left
// alone: somebody wrote them by hand on the SD card.

// newFileText is what the text view shows when there is no file yet.
const newFileText = newFileHeader + "SSID=''\nPASSWORD=''\n"

// Text returns the text of the file. A missing file gives a text to fill in.
func Text(path string) (string, error) {
	text, err := readFile(path)
	if err == nil && text == "" {
		text = newFileText
	}
	return text, err
}

// SaveText checks the text and writes it to the file. When problems is not
// empty, the file was not changed.
func SaveText(path, text string) (problems []string, err error) {
	old, err := readFile(path)
	if err != nil {
		return nil, err
	}
	text = normalize(text)
	if problems := checkText(text, old); len(problems) > 0 {
		return problems, nil
	}
	return nil, replaceFile(path, text)
}

// normalize gives the text Unix line ends, no byte order mark and a line end
// after the last line: the shell would take the others as part of a value.
func normalize(text string) string {
	text = strings.ReplaceAll(strings.TrimPrefix(text, "\ufeff"), "\r\n", "\n")
	if text != "" && !strings.HasSuffix(text, "\n") {
		text += "\n"
	}
	return text
}

var commentOrEmpty = regexp.MustCompile(`^[ \t]*(#.*)?$`)

// checkText returns what is wrong with the text, line by line. old is the
// text that the file has now.
func checkText(text, old string) (problems []string) {
	oldLines := strings.Split(old, "\n")
	number := 0
	for line := range strings.Lines(text) {
		number++
		line = strings.TrimSuffix(line, "\n")
		if slices.Contains(oldLines, line) {
			continue
		}
		if problem := checkLine(line); problem != "" {
			problems = append(problems, fmt.Sprintf("Line %d: %s", number, problem))
		}
	}
	return problems
}

func checkLine(line string) string {
	if !utf8.ValidString(line) || strings.ContainsFunc(line, func(r rune) bool { return r != '\t' && unicode.IsControl(r) }) {
		return "there is a character that is not allowed."
	}
	if commentOrEmpty.MatchString(line) {
		return ""
	}
	match := assignment.FindStringSubmatch(line)
	if match == nil {
		return "write a setting as NAME='value', without spaces around \"=\", or start the line with # for a note."
	}
	if !slices.Contains(keys, match[1]) {
		return "there is no setting " + match[1] + ". The settings are " + strings.Join(keys, ", ") + "."
	}
	return checkValue(match[2])
}

const (
	quotesNeeded = "put the value in single quotes: NAME='value'."
	quoteOpen    = "a quote is not closed."
)

// checkValue checks that a shell value is one plain text. It reads the value
// like unquote, and refuses everything that the shell would replace or run.
func checkValue(raw string) string {
	var quote rune // the open quote, or 0
	escaped, ended := false, false
	for _, r := range raw {
		switch {
		case ended:
			if r == '#' {
				return "" // a note after the value
			}
			if r != ' ' && r != '\t' {
				return quotesNeeded
			}
		case escaped:
			escaped = false
		case quote == '\'':
			if r == quote {
				quote = 0
			}
		case r == '\\':
			escaped = true
		case r == '$' || r == '`':
			return quotesNeeded
		case quote == '"':
			if r == quote {
				quote = 0
			}
		case r == '"' || r == '\'':
			quote = r
		case r == ' ' || r == '\t':
			ended = true
		case strings.ContainsRune(";&|<>()~", r):
			return quotesNeeded
		}
	}
	if quote != 0 || escaped {
		return quoteOpen
	}
	return ""
}
