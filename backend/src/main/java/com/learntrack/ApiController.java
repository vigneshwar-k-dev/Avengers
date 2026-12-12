package com.learntrack;

import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class ApiController {
    private final GoalRepository goals;
    private final TopicRepository topics;
    private final SessionRepository sessions;
    private final ProfileRepository profiles;

    public ApiController(GoalRepository goals, TopicRepository topics, SessionRepository sessions, ProfileRepository profiles) {
        this.goals = goals;
        this.topics = topics;
        this.sessions = sessions;
        this.profiles = profiles;
    }

    // Everything the website needs when it opens
    @GetMapping("/data")
    public Map<String, Object> all() {
        return Map.of("goals", goals.findAll(), "topics", topics.findAll(), "sessions", sessions.findAll(), "profile", profile());
    }

    private Profile profile() {
        return profiles.findById(1L).orElseGet(Profile::new);
    }

    @PutMapping("/profile")
    public Profile saveProfile(@Valid @RequestBody Profile p) {
        p.id = 1L;
        return profiles.save(p);
    }

    /* ---------- Goals ---------- */
    @PostMapping("/goals")
    public Goal createGoal(@Valid @RequestBody Goal g) {
        return goals.save(g);
    }

    @PutMapping("/goals/{id}")
    public Goal updateGoal(@PathVariable String id, @Valid @RequestBody Goal g) {
        g.id = id;
        return goals.save(g);
    }

    // Deleting a goal also deletes its topics and sessions
    @DeleteMapping("/goals/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteGoal(@PathVariable String id) {
        sessions.deleteByGoalId(id);
        topics.deleteByGoalId(id);
        goals.deleteById(id);
    }

    /* ---------- Topics ---------- */
    @PostMapping("/topics")
    public Topic createTopic(@Valid @RequestBody Topic t) {
        requireGoal(t.goalId);
        return topics.save(t);
    }

    @PutMapping("/topics/{id}")
    public Topic updateTopic(@PathVariable String id, @Valid @RequestBody Topic t) {
        requireGoal(t.goalId);
        t.id = id;
        return topics.save(t);
    }

    @DeleteMapping("/topics/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteTopic(@PathVariable String id) {
        sessions.clearTopic(id);
        topics.deleteById(id);
    }

    /* ---------- Study sessions ---------- */
    @PostMapping("/sessions")
    public StudySession createSession(@Valid @RequestBody StudySession s) {
        requireGoal(s.goalId);
        return sessions.save(s);
    }

    @PutMapping("/sessions/{id}")
    public StudySession updateSession(@PathVariable String id, @Valid @RequestBody StudySession s) {
        requireGoal(s.goalId);
        s.id = id;
        return sessions.save(s);
    }

    @DeleteMapping("/sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteSession(@PathVariable String id) {
        sessions.deleteById(id);
    }

    // Every topic and session must belong to a real goal
    private void requireGoal(String goalId) {
        if (!goals.existsById(goalId)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Goal does not exist");
    }
}