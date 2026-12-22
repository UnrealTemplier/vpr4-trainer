//go:build linux || darwin

package main

import (
	"os"
	"testing"
	"time"
)

func TestShellCommandQuotesArguments(t *testing.T) {
	got := shellCommand("/tmp/server", []string{"-dir", "build dir", "a'b"})
	want := `'/tmp/server' '-dir' 'build dir' 'a'"'"'b'`
	if got != want {
		t.Fatalf("Команда не экранирована правильно: %q вместо %q", got, want)
	}
}

func TestMacTerminalCommandSetsChildEnv(t *testing.T) {
	got := macTerminalCommand("/tmp/server", []string{"-dir", "build dir", "a'b"})
	want := `VPR4_TERMINAL_CHILD=1 '/tmp/server' '-dir' 'build dir' 'a'"'"'b'`
	if got != want {
		t.Fatalf("Команда macOS Terminal сформирована неверно: %q вместо %q", got, want)
	}
}

func TestAppleScriptStringEscapesSpecialCharacters(t *testing.T) {
	got := appleScriptString("a\\b\"c")
	want := "\"a\\\\b\\\"c\""
	if got != want {
		t.Fatalf("Строка AppleScript не экранирована правильно: %q вместо %q", got, want)
	}
}

func TestEnterMonitorReceivesEnter(t *testing.T) {
	originalStdin := os.Stdin
	reader, writer, err := os.Pipe()
	if err != nil {
		t.Fatalf("Не удалось создать канал ввода: %v", err)
	}
	os.Stdin = reader
	defer func() {
		os.Stdin = originalStdin
		_ = reader.Close()
		_ = writer.Close()
	}()

	monitor := newEnterMonitor()
	monitor.start()
	if _, err := writer.Write([]byte("\n")); err != nil {
		t.Fatalf("Не удалось передать Enter: %v", err)
	}
	select {
	case <-monitor.enter:
	case <-time.After(time.Second):
		t.Fatal("Монитор ввода не получил Enter")
	}
}
