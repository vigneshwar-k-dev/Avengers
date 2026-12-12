package com.learntrack;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;

@RestController
@RequestMapping("/api")
public class AiController {
    public record AiRequest(String role, Integer months, String level, String topic) { }

    private static final String URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
    private final RestClient http = RestClient.create();

    @Value("${gemini.api-key}")
    private String apiKey;

    @PostMapping("/ai")
    public ResponseEntity<Map<String, Object>> ask(@RequestBody AiRequest req) {
        if (apiKey.isBlank()) return error(500, "GEMINI_API_KEY is not set on the server.");
        if (req.role() == null || req.role().isBlank()) return error(400, "Role is required.");
        try {
            JsonNode array = new com.fasterxml.jackson.databind.ObjectMapper().readTree(callGemini(buildPrompt(req)));
            List<String> items = new ArrayList<>();
            for (JsonNode node : array) {
                if (node.isTextual() && items.size() < 40) items.add(node.asText());
            }
            return ResponseEntity.ok(Map.of("items", items));
        } catch (Exception e) {
            return error(502, "AI request failed: " + e.getMessage());
        }
    }

    private String callGemini(String prompt) {
        Map<String, Object> body = Map.of(
            "contents", List.of(Map.of("parts", List.of(Map.of("text", prompt)))),
            "generationConfig", Map.of("responseMimeType", "application/json"));
        JsonNode response = http.post().uri(URL).header("x-goog-api-key", apiKey)
            .contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
        return response.at("/candidates/0/content/parts/0/text").asText();
    }

    private String buildPrompt(AiRequest r) {
        String level = r.level() == null || r.level().isBlank() ? "Beginner" : cut(r.level(), 20);
        String student = "The student's level is " + level + " and their goal is \"" + cut(r.role(), 100) + "\". Match the difficulty to that level.";
        String format = "Reply with only a JSON array of strings, each under 70 characters.";
        if (r.topic() != null && !r.topic().isBlank()) {
            return student + " For \"" + cut(r.topic(), 100) + "\", list 3 Basic, 4 Intermediate and 5 Advanced questions or tasks, each starting with its difficulty. " + format;
        }
        int months = r.months() == null ? 3 : Math.max(1, Math.min(24, r.months()));
        return student + " Plan " + months + " months. First give 12 to 20 concepts as \"Basic - concept\", \"Intermediate - concept\" or \"Advanced - concept\". "
            + "Then give exactly 3 basic, 4 intermediate and 5 advanced practice questions as \"Problem solving: Basic - question\" (using the matching difficulty). " + format;
    }

    private String cut(String text, int max) {
        return text.length() > max ? text.substring(0, max) : text;
    }

    private ResponseEntity<Map<String, Object>> error(int status, String message) {
        return ResponseEntity.status(status).body(Map.of("error", message));
    }
}