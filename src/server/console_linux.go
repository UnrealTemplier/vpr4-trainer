//go:build linux

package main

import (
	"os"
	"syscall"
	"unsafe"
)

func hasConsole() bool {
	var settings syscall.Termios
	_, _, errno := syscall.Syscall(
		syscall.SYS_IOCTL,
		os.Stdin.Fd(),
		syscall.TCGETS,
		uintptr(unsafe.Pointer(&settings)),
	)
	return errno == 0
}
