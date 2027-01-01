"""Catalog difficulty values shared by the seed records and ORM."""

import enum


class Difficulty(str, enum.Enum):
    EASY = "easy"
    MEDIUM = "medium"
    HARD = "hard"
