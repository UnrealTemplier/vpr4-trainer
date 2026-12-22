//go:build !linux && !darwin && !windows

package main

import "os"

func hasConsole() bool {
	info, err := os.Stdin.Stat()
	return err == nil && info.Mode()&os.ModeCharDevice != 0
}
