package com.learntrack;

import jakarta.persistence.*;
import jakarta.validation.constraints.*;

@Entity
public class StudySession {
    @Id @NotBlank @Size(max = 40) public String id;
    @NotBlank public String goalId;
    public String topicId = "";
    @NotBlank @Column(name = "study_date") public String date;
    @Min(1) @Max(1440) public int minutes;
    @Size(max = 2000) @Column(length = 2000) public String notes = "";
}