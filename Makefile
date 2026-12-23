AI_PYTHON ?= ai-service/.venv/bin/python

.PHONY: check test build integration services migrate frontend backend ai

check: test build
	docker compose config --quiet
	npm --prefix backend run db:validate
	npm --prefix frontend run lint -- --max-warnings 0

test:
	npm --prefix frontend test
	npm --prefix backend run test:unit
	cd ai-service && "$(abspath $(AI_PYTHON))" -B -m unittest discover -s tests

build:
	npm --prefix frontend run build

integration:
	"$(AI_PYTHON)" -B scripts/test-integration.py

services:
	docker compose up -d --wait

migrate:
	npm --prefix backend run db:deploy
	npm --prefix backend run db:generate

frontend:
	npm --prefix frontend run dev -- --strictPort

backend:
	npm --prefix backend run dev

ai:
	cd ai-service && "$(abspath $(AI_PYTHON))" -m uvicorn fleetmind_command:app --host 127.0.0.1 --port 8002
