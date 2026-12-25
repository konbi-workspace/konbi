"""The installation's brand (.env BRAND_NAME) and team (TEAM_NAME: everyone's group and shared
address). A server whose .env names neither was installed before they existed: konbi."""
import os

NAME = os.environ.get("BRAND_NAME") or "konbi"
TEAM = os.environ.get("TEAM_NAME") or "konbi"
