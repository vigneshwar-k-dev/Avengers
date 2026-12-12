package com.learntrack;

import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface GoalRepository extends JpaRepository<Goal, String> { }

interface TopicRepository extends JpaRepository<Topic, String> {
    void deleteByGoalId(String goalId);
}

interface SessionRepository extends JpaRepository<StudySession, String> {
    void deleteByGoalId(String goalId);

    // When a topic is deleted, its sessions stay but lose the topic
    @Modifying
    @Query("update StudySession s set s.topicId = '' where s.topicId = :topicId")
    void clearTopic(@Param("topicId") String topicId);
}

interface ProfileRepository extends JpaRepository<Profile, Long> { }