package com.learntrack;

import jakarta.persistence.*;

// There is only one profile, always stored with id 1
@Entity
public class Profile {
    @Id public Long id = 1L;
    public String name = "Student";
    public String email = "";
    public String theme = "light";
}