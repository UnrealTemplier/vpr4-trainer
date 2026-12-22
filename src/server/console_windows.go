//go:build windows

package main

import (
	"os"
	"syscall"
	"unsafe"
)

var getConsoleMode = syscall.NewLazyDLL("kernel32.dll").NewProc("GetConsoleMode")

func hasConsole() bool {
	var mode uint32
	result, _, _ := getConsoleMode.Call(
		os.Stdin.Fd(),
		uintptr(unsafe.Pointer(&mode)),
	)
	return result != 0
}
