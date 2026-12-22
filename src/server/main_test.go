package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestStaticHandlerMarksLocalServer(t *testing.T) {
	handler := newStaticHandler(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusNoContent)
	}))
	request := httptest.NewRequest(http.MethodHead, "/", nil)
	response := httptest.NewRecorder()

	handler.ServeHTTP(response, request)

	if got := response.Header().Get(localServerHeader); got != localServerValue {
		t.Fatalf("Заголовок локального сервера: получено %q, ожидалось %q", got, localServerValue)
	}
}
