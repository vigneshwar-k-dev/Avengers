package com.learntrack;

import jakarta.persistence.*;
import jakarta.validation.constraints.*;

@Entity
public class Topic {
    @Id @NotBlank @Size(max = 40) public String id;
    @NotBlank public String goalId;
    @NotBlank @Size(max = 200) @Column(length = 200) public String name;
    public boolean completed;
}