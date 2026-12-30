#!/usr/bin/env bash
#
# Teste ponta a ponta do FinanceOS: sobe um Postgres descartável em Docker,
# aplica as migrations, inicia a API com o relógio fixo em 30/12/2026 e roda
# os roteiros de backend/test/ (regras de negócio e isolamento entre
# usuários). Desmonta tudo ao sair, passando ou não.
#
# Uso:
#   ./scripts/teste-ponta-a-ponta.sh
#
# Pega o que os testes do jest não pegam (eles usam banco simulado): foi assim
# que apareceram os bugs de recorrência corrigidos em 1423d90.
#
# Requisitos: docker, node 20+. Usa as portas 5440 (banco) e 3999 (API) só em
# 127.0.0.1; a 5433 é de outro projeto nesta máquina e não é tocada.

set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
BACKEND="$RAIZ/backend"
CONTAINER="financeos-teste-$$"
PORTA_BANCO=5440
PORTA_API=3999
LOG="$(mktemp -t financeos-api.XXXXXX.log)"
API_PID=""

limpar() {
  [[ -n "$API_PID" ]] && kill "$API_PID" 2>/dev/null || true
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}
trap limpar EXIT

echo "→ Postgres descartável ($CONTAINER, porta $PORTA_BANCO)"
docker run -d --name "$CONTAINER" -e POSTGRES_USER=ft -e POSTGRES_PASSWORD=ft -e POSTGRES_DB=ft \
  -p "127.0.0.1:$PORTA_BANCO:5432" postgres:17-alpine >/dev/null
until docker exec "$CONTAINER" pg_isready -U ft -d ft >/dev/null 2>&1; do sleep 0.5; done
sleep 1

# Variáveis do processo vencem o backend/.env, que o ConfigModule também lê.
export NODE_ENV=development PORT=$PORTA_API API_PREFIX=/api/v1
export DATABASE_URL="postgres://ft:ft@127.0.0.1:$PORTA_BANCO/ft"
export JWT_SECRET="$(openssl rand -hex 32)" JWT_REFRESH_SECRET="$(openssl rand -hex 32)"
export JWT_EXPIRATION=1h JWT_REFRESH_EXPIRATION=7d
export CARD_ENCRYPTION_KEY="$(openssl rand -hex 32)" FRONTEND_URL=http://localhost:3001
export RELOGIO_FIXO=2026-12-30T12:00:00Z

cd "$BACKEND"
echo "→ migrations"
npx typeorm-ts-node-commonjs migration:run -d src/database/data-source.ts >/dev/null
echo "→ build"
npx nest build >/dev/null

echo "→ API na porta $PORTA_API (log em $LOG)"
node -r ./test/relogio-fixo.cjs dist/main >"$LOG" 2>&1 &
API_PID=$!
for _ in $(seq 1 60); do
  grep -q "running on port" "$LOG" && break
  kill -0 "$API_PID" 2>/dev/null || { echo "A API não subiu:"; tail -20 "$LOG"; exit 1; }
  sleep 1
done

export API_URL="http://localhost:$PORTA_API/api/v1"
resultado=0
for roteiro in test/ponta-a-ponta.mjs test/isolamento.mjs; do
  echo "→ $roteiro"
  node "$roteiro" || resultado=1
done
exit $resultado
