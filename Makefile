.DEFAULT_GOAL := help
# Local builds use private development references. A release archive needs an explicit version.
IMAGE ?= docketeer-local:dev
DEV_IMAGE ?= docketeer-local-development:dev
BROWSER := docker compose -p docketeer-modern-browser -f extension/docker-compose-browser.yaml

.PHONY: help build-prod build-extension-dev verify-dev verify-prod prod-config extension-dev-config browser-config browser-dev browser-down browser-logs package verify-native verify-native-local push-extension
help:
	@echo 'make build-prod | build-extension-dev | verify-prod IMAGE=<local image>'
	@echo 'make browser-dev | browser-logs | browser-down'
	@echo 'For strict multi-platform qualification, see docs/Packaging.md'

build-prod:
	docker buildx build --load --build-arg REVISION="$$(git rev-parse HEAD)" -t "$(IMAGE)" -f extension/dockerfile.prod .

build-extension-dev:
	docker buildx build --load --target development -t "$(DEV_IMAGE)" -f extension/dockerfile.prod .

prod-config:
	MAILTRAP_TOKEN= DESKTOP_PLUGIN_IMAGE="$${DESKTOP_PLUGIN_IMAGE:-$(IMAGE)}" docker compose -f extension/docker-compose-prod.yaml config --format json

extension-dev-config:
	MAILTRAP_TOKEN= DESKTOP_PLUGIN_IMAGE="$${DESKTOP_PLUGIN_IMAGE:-$(DEV_IMAGE)}" docker compose -f extension/docker-compose-dev.yaml config --format json

browser-config:
	MAILTRAP_TOKEN= DESKTOP_PLUGIN_IMAGE="$(DEV_IMAGE)" $(BROWSER) config --format json

browser-dev:
	DESKTOP_PLUGIN_IMAGE="$(DEV_IMAGE)" $(BROWSER) up --build --watch

browser-down:
	DESKTOP_PLUGIN_IMAGE="$(DEV_IMAGE)" $(BROWSER) down

browser-logs:
	DESKTOP_PLUGIN_IMAGE="$(DEV_IMAGE)" $(BROWSER) logs --tail=100 docketeer

verify-dev:
	python3 -B tests/qualification/development.py "$(DEV_IMAGE)"

verify-prod:
	sh extension/smoke-image.sh "$(IMAGE)" "$(or $(ARCH),$(shell docker image inspect --format '{{.Architecture}}' "$(IMAGE)"))"
	python3 -B tests/qualification/sqlite_api.py "$(IMAGE)"
	python3 -B tests/qualification/engine_routes.py "$(IMAGE)"
	python3 -B tests/qualification/context_target.py "$(IMAGE)"
	python3 -B tests/qualification/monitoring.py "$(IMAGE)"

package verify-native verify-native-local:
	node extension/release.cjs "$@" "$(VERSION)"

push-extension:
	node extension/release.cjs publish "$(VERSION)"
