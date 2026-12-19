package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHandleAICompareDefaultModelAndReasoning(t *testing.T) {
	t.Setenv("OPENROUTER_API_KEY", "test-key")
	t.Setenv("OPENROUTER_MODEL", "")
	t.Setenv("OPENROUTER_REASONING_EFFORT", "")

	var captured map[string]interface{}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
			t.Errorf("failed to decode request body: %v", err)
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"choices": []map[string]interface{}{
				{
					"message": map[string]interface{}{
						"role":    "assistant",
						"content": "Hola desde DeepSeek",
					},
				},
			},
		})
	}))
	defer mock.Close()

	prevURL := openRouterChatURL
	openRouterChatURL = mock.URL
	t.Cleanup(func() { openRouterChatURL = prevURL })

	srv := &Server{}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/compare", bytes.NewBufferString(`{"language":"es","messages":[{"role":"user","content":"Hola"}]}`))
	rec := httptest.NewRecorder()

	srv.HandleAICompare(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if got := captured["model"]; got != "~deepseek/deepseek-flash-latest" {
		t.Fatalf("expected default model ~deepseek/deepseek-flash-latest, got %v", got)
	}
	reasoning, ok := captured["reasoning"].(map[string]interface{})
	if !ok {
		t.Fatalf("expected reasoning object in request, got %T (%v)", captured["reasoning"], captured["reasoning"])
	}
	if got := reasoning["effort"]; got != "low" {
		t.Fatalf("expected reasoning.effort low, got %v", got)
	}

	body := rec.Body.String()
	if !strings.Contains(body, "Hola desde DeepSeek") {
		t.Fatalf("expected SSE body to contain response content, got %q", body)
	}
	if !strings.Contains(body, "data: [DONE]") {
		t.Fatalf("expected SSE body to contain [DONE], got %q", body)
	}
}

func TestHandleAICompareEnvOverrides(t *testing.T) {
	t.Setenv("OPENROUTER_API_KEY", "test-key")
	t.Setenv("OPENROUTER_MODEL", "custom/model-test")
	t.Setenv("OPENROUTER_REASONING_EFFORT", "none")

	var captured map[string]interface{}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
			t.Errorf("failed to decode request body: %v", err)
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"choices": []map[string]interface{}{
				{
					"message": map[string]interface{}{
						"role":    "assistant",
						"content": "ok",
					},
				},
			},
		})
	}))
	defer mock.Close()

	prevURL := openRouterChatURL
	openRouterChatURL = mock.URL
	t.Cleanup(func() { openRouterChatURL = prevURL })

	srv := &Server{}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/compare", bytes.NewBufferString(`{"language":"en","messages":[{"role":"user","content":"hi"}]}`))
	rec := httptest.NewRecorder()

	srv.HandleAICompare(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if got := captured["model"]; got != "custom/model-test" {
		t.Fatalf("expected overridden model custom/model-test, got %v", got)
	}
	reasoning, ok := captured["reasoning"].(map[string]interface{})
	if !ok {
		t.Fatalf("expected reasoning object in request, got %T (%v)", captured["reasoning"], captured["reasoning"])
	}
	if got := reasoning["effort"]; got != "none" {
		t.Fatalf("expected reasoning.effort none, got %v", got)
	}
}

func TestHandleAICompareToolCallSecondRequestError(t *testing.T) {
	t.Setenv("OPENROUTER_API_KEY", "test-key")
	t.Setenv("OPENROUTER_MODEL", "")
	t.Setenv("OPENROUTER_REASONING_EFFORT", "")

	callCount := 0
	var secondCaptured map[string]interface{}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		callCount++
		if callCount == 1 {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"choices": [{
					"message": {
						"role": "assistant",
						"tool_calls": [{
							"id": "call_1",
							"type": "function",
							"function": {
								"name": "unknown_tool_for_test",
								"arguments": "{}"
							}
						}],
						"reasoning_details": [{"type": "reasoning.text", "text": "thinking"}]
					}
				}]
			}`))
			return
		}

		if err := json.NewDecoder(r.Body).Decode(&secondCaptured); err != nil {
			t.Errorf("failed to decode second request body: %v", err)
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"error":{"message":"No endpoints found","code":404}}`))
	}))
	defer mock.Close()

	prevURL := openRouterChatURL
	openRouterChatURL = mock.URL
	t.Cleanup(func() { openRouterChatURL = prevURL })

	srv := &Server{}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/compare", bytes.NewBufferString(`{"language":"es","messages":[{"role":"user","content":"test"}]}`))
	rec := httptest.NewRecorder()

	srv.HandleAICompare(rec, req)

	if callCount != 2 {
		t.Fatalf("expected 2 OpenRouter calls, got %d", callCount)
	}
	if got := secondCaptured["model"]; got != "~deepseek/deepseek-flash-latest" {
		t.Fatalf("expected second request model ~deepseek/deepseek-flash-latest, got %v", got)
	}
	if got := secondCaptured["stream"]; got != true {
		t.Fatalf("expected second request stream=true, got %v", got)
	}
	reasoning, ok := secondCaptured["reasoning"].(map[string]interface{})
	if !ok || reasoning["effort"] != "low" {
		t.Fatalf("expected second request reasoning.effort=low, got %v", secondCaptured["reasoning"])
	}

	msgs, ok := secondCaptured["messages"].([]interface{})
	if !ok {
		t.Fatalf("expected messages array in second request, got %T", secondCaptured["messages"])
	}
	foundReasoningDetails := false
	for _, rawMsg := range msgs {
		msg, ok := rawMsg.(map[string]interface{})
		if ok && msg["role"] == "assistant" {
			if details, exists := msg["reasoning_details"].([]interface{}); exists && len(details) == 1 {
				foundReasoningDetails = true
			}
		}
	}
	if !foundReasoningDetails {
		t.Fatalf("expected reasoning_details to be preserved in assistant message, got messages: %v", msgs)
	}

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected HTTP 404 from second request error, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Fatalf("expected application/json Content-Type on error, got %q", ct)
	}
	var errResp struct {
		Error string `json:"error"`
		Code  int    `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
		t.Fatalf("expected valid JSON error body, got %q: %v", rec.Body.String(), err)
	}
	if errResp.Error != "AI API error: 404" || errResp.Code != http.StatusNotFound {
		t.Fatalf("unexpected error JSON: %+v", errResp)
	}
}
