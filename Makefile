.PHONY: install frontend build test typecheck

install:
	cd frontend && npm ci

frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

test:
	cd frontend && npm test

typecheck:
	cd frontend && npm run typecheck
