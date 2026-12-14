#!/usr/bin/env bash
# =============================================================================
# Monitoring and alerts (Cloud Monitoring) for the military registration app.
#
# Creates (or updates — the script is idempotent, found by the display names):
#   • a notification channel: e-mail ALERT_EMAIL;
#   • an uptime check of https://<APP_DOMAIN><HEALTH_PATH> (every 5 min from several regions) and an alert on it;
#   • an alert on the share of 5xx answers of the Cloud Run service > 2% for 5 min;
#   • alerts on a failed execution of the Cloud Run Jobs of the migrations and of the daily job;
#   • an alert on the disk of Cloud SQL filled above 80%;
#   • a log-based metric «errors of the daily job» (severity ≥ ERROR in its logs) and an alert on it —
#     the daily job swallows the failures of single steps (a site down, a card not anonymised) and still ends well.
#
# Run (as project Owner or Monitoring Admin + Logging Admin), NOT started by the deploy:
#   PROJECT_ID=accounting-project-1aecf APP_DOMAIN=hr.company.ua ALERT_EMAIL=admin@company.ua ./infra/monitoring.sh
# The platform layout (deploy/cloudrun.yaml, workflow deploy-platform.yml) has other names:
#   RUN_SERVICE=oblik MIGRATE_JOB=oblik-migrate DAILY_JOB=oblik-daily HEALTH_PATH=/oblik/api/health \
#   SQL_INSTANCE=<instance> PROJECT_ID=… APP_DOMAIN=… ALERT_EMAIL=… ./infra/monitoring.sh
#
# Needs the gcloud components alpha and beta (present in Cloud Shell): the alert policies and the notification
# channels are there.
# ARMOR_POLICY — the Cloud Armor policy of infra/cloud-armor.sh: with a country filter the uptime checkers (USA,
#   Europe, Asia) get 403, so the script lets only GET of the health path through it (rule 2900). Empty — skip.
# Cost (Dec 2026): uptime checks and alert policies of this size are within the free quotas; the log-based metric —
#   a few lines a day. See https://cloud.google.com/stackdriver/pricing
# =============================================================================
set -euo pipefail

: "${PROJECT_ID:?Вкажіть PROJECT_ID}"
: "${APP_DOMAIN:?Вкажіть APP_DOMAIN — домен застосунку (hr.company.ua)}"
: "${ALERT_EMAIL:?Вкажіть ALERT_EMAIL — адресу, на яку надходитимуть алерти}"
REGION="${REGION:-us-east4}"
RUN_SERVICE="${RUN_SERVICE:-military-registry-api}"
MIGRATE_JOB="${MIGRATE_JOB:-military-registry-migrate}"
DAILY_JOB="${DAILY_JOB:-military-registry-daily}"
SQL_INSTANCE="${SQL_INSTANCE:-military-registry-db-us}"
HEALTH_PATH="${HEALTH_PATH:-/api/health}"
PREFIX="${PREFIX:-mr}"
ARMOR_POLICY="${ARMOR_POLICY:-mr-web-armor}"
# share of 5xx answers (0.02 = 2%) and the filled disk of Cloud SQL (0.8 = 80%)
ERROR_RATIO="${ERROR_RATIO:-0.02}"
DISK_RATIO="${DISK_RATIO:-0.8}"
# lines of the daily job that are expected and handled (the decree site is often down — there is a fallback)
DAILY_LOG_EXCLUDE="${DAILY_LOG_EXCLUDE:-Decree check failed}"

# a connection name project:region:instance is accepted too
SQL_INSTANCE="${SQL_INSTANCE##*:}"
UPTIME_NAME="${PREFIX}: ${APP_DOMAIN}${HEALTH_PATH}"
LOG_METRIC="${PREFIX}_daily_job_errors"

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
exists() { "$@" >/dev/null 2>&1; }
# a value inside a JSON string: backslashes and double quotes escaped
json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

gcloud config set project "$PROJECT_ID" >/dev/null
gcloud services enable monitoring.googleapis.com logging.googleapis.com >/dev/null

say "Канал сповіщень: ${ALERT_EMAIL}"
CHANNEL="$(gcloud beta monitoring channels list \
  --filter="type=\"email\" AND labels.email_address=\"${ALERT_EMAIL}\"" --format='value(name)' --limit=1)"
if [ -z "$CHANNEL" ]; then
  CHANNEL="$(gcloud beta monitoring channels create --type=email \
    --display-name="Військовий облік: ${ALERT_EMAIL}" \
    --channel-labels="email_address=${ALERT_EMAIL}" --format='value(name)')"
fi
echo "  ${CHANNEL}"

# create or replace one alert policy from a JSON file, found by its display name
policy() {
  local display="$1" file="$2" name
  name="$(gcloud alpha monitoring policies list --filter="displayName=\"${display}\"" --format='value(name)' --limit=1)"
  if [ -n "$name" ]; then
    gcloud alpha monitoring policies update "$name" --policy-from-file="$file" --quiet >/dev/null
    echo "  оновлено: ${display}"
  else
    gcloud alpha monitoring policies create --policy-from-file="$file" --quiet >/dev/null
    echo "  створено: ${display}"
  fi
}

# the common part of every policy: the channel, the documentation, closing by itself after a day without the problem
policy_json() { # policy_json <display name> <documentation (markdown)> <conditions JSON>
  cat <<JSON
{
  "displayName": "$1",
  "combiner": "OR",
  "enabled": true,
  "notificationChannels": ["${CHANNEL}"],
  "alertStrategy": { "autoClose": "86400s" },
  "documentation": { "mimeType": "text/markdown", "content": "$2" },
  "conditions": [$3]
}
JSON
}

say "Uptime check ${UPTIME_NAME}"
CHECK="$(gcloud monitoring uptime list-configs --filter="displayName=\"${UPTIME_NAME}\"" --format='value(name)' --limit=1)"
if [ -z "$CHECK" ]; then
  gcloud monitoring uptime create "$UPTIME_NAME" \
    --resource-type=uptime-url --resource-labels="host=${APP_DOMAIN},project_id=${PROJECT_ID}" \
    --protocol=https --port=443 --path="$HEALTH_PATH" --request-method=get \
    --period=5 --timeout=10 --matcher-type=contains-string --matcher-content='"status":"ok"' >/dev/null
  CHECK="$(gcloud monitoring uptime list-configs --filter="displayName=\"${UPTIME_NAME}\"" --format='value(name)' --limit=1)"
else
  gcloud monitoring uptime update "${CHECK##*/}" --path="$HEALTH_PATH" --period=5 --timeout=10 \
    --matcher-type=contains-string --matcher-content='"status":"ok"' >/dev/null
fi
CHECK_ID="${CHECK##*/}"
echo "  ${CHECK_ID}"

if [ -n "$ARMOR_POLICY" ] && exists gcloud compute security-policies describe "$ARMOR_POLICY"; then
  say "Cloud Armor ${ARMOR_POLICY}: перевірка доступності — з будь-якої країни, лише GET ${HEALTH_PATH}"
  ARMOR_ARGS=(--security-policy="$ARMOR_POLICY" --action=allow
    --expression="request.method == 'GET' && request.path == '${HEALTH_PATH}'"
    --description="Uptime check: лише ${HEALTH_PATH}")
  if exists gcloud compute security-policies rules describe 2900 --security-policy="$ARMOR_POLICY"; then
    gcloud compute security-policies rules update 2900 "${ARMOR_ARGS[@]}" >/dev/null
  else
    gcloud compute security-policies rules create 2900 "${ARMOR_ARGS[@]}" >/dev/null
  fi
  echo "  правило 2900"
fi

say "Алерти"
policy_json "${PREFIX}: застосунок недоступний (${APP_DOMAIN})" \
  "Перевірка https://${APP_DOMAIN}${HEALTH_PATH} не проходить з двох і більше регіонів. Див. docs/DEPLOYMENT.md, «Моніторинг і алерти»." \
  "{
    \"displayName\": \"Uptime ${HEALTH_PATH}\",
    \"conditionThreshold\": {
      \"filter\": \"metric.type=\\\"monitoring.googleapis.com/uptime_check/check_passed\\\" AND resource.type=\\\"uptime_url\\\" AND metric.label.check_id=\\\"${CHECK_ID}\\\"\",
      \"aggregations\": [{ \"alignmentPeriod\": \"300s\", \"perSeriesAligner\": \"ALIGN_NEXT_OLDER\",
        \"crossSeriesReducer\": \"REDUCE_COUNT_FALSE\", \"groupByFields\": [\"resource.label.host\"] }],
      \"comparison\": \"COMPARISON_GT\", \"thresholdValue\": 1, \"duration\": \"300s\",
      \"trigger\": { \"count\": 1 }
    }
  }" >"$TMP/uptime.json"
policy "${PREFIX}: застосунок недоступний (${APP_DOMAIN})" "$TMP/uptime.json"

RUN_FILTER="resource.type=\\\"cloud_run_revision\\\" AND resource.label.service_name=\\\"${RUN_SERVICE}\\\" AND metric.type=\\\"run.googleapis.com/request_count\\\""
policy_json "${PREFIX}: помилки 5xx ${RUN_SERVICE} > ${ERROR_RATIO}" \
  "Частка відповідей 5xx сервісу Cloud Run ${RUN_SERVICE} понад ${ERROR_RATIO} протягом 5 хв. Логи: Cloud Run → ${RUN_SERVICE} → Logs (severity ≥ ERROR)." \
  "{
    \"displayName\": \"5xx / усі запити\",
    \"conditionThreshold\": {
      \"filter\": \"${RUN_FILTER} AND metric.label.response_code_class=\\\"5xx\\\"\",
      \"aggregations\": [{ \"alignmentPeriod\": \"60s\", \"perSeriesAligner\": \"ALIGN_RATE\",
        \"crossSeriesReducer\": \"REDUCE_SUM\", \"groupByFields\": [\"resource.label.service_name\"] }],
      \"denominatorFilter\": \"${RUN_FILTER}\",
      \"denominatorAggregations\": [{ \"alignmentPeriod\": \"60s\", \"perSeriesAligner\": \"ALIGN_RATE\",
        \"crossSeriesReducer\": \"REDUCE_SUM\", \"groupByFields\": [\"resource.label.service_name\"] }],
      \"comparison\": \"COMPARISON_GT\", \"thresholdValue\": ${ERROR_RATIO}, \"duration\": \"300s\",
      \"trigger\": { \"count\": 1 }
    }
  }" >"$TMP/5xx.json"
policy "${PREFIX}: помилки 5xx ${RUN_SERVICE} > ${ERROR_RATIO}" "$TMP/5xx.json"

# a failed execution of a Cloud Run Job: <job> <what it means>
job_alert() {
  local job="$1" doc="$2" display="${PREFIX}: Cloud Run Job ${1} завершився помилкою"
  policy_json "$display" "$doc" \
    "{
      \"displayName\": \"Невдале виконання ${job}\",
      \"conditionThreshold\": {
        \"filter\": \"metric.type=\\\"run.googleapis.com/job/completed_execution_count\\\" AND resource.type=\\\"cloud_run_job\\\" AND resource.label.job_name=\\\"${job}\\\" AND metric.label.result=\\\"failed\\\"\",
        \"aggregations\": [{ \"alignmentPeriod\": \"300s\", \"perSeriesAligner\": \"ALIGN_DELTA\",
          \"crossSeriesReducer\": \"REDUCE_SUM\", \"groupByFields\": [\"resource.label.job_name\"] }],
        \"comparison\": \"COMPARISON_GT\", \"thresholdValue\": 0, \"duration\": \"0s\",
        \"trigger\": { \"count\": 1 }
      }
    }" >"$TMP/job-${job}.json"
  policy "$display" "$TMP/job-${job}.json"
}
job_alert "$MIGRATE_JOB" \
  "Міграції БД не виконано — деплой зупинився, працює попередня версія API. gcloud run jobs executions list --job ${MIGRATE_JOB} --region ${REGION} → Logs."
job_alert "$DAILY_JOB" \
  "Щоденна задача (07:00, Київ) впала: нагадування, строк мобілізації, квота, строки зберігання не виконано. gcloud run jobs executions list --job ${DAILY_JOB} --region ${REGION} → Logs; повторити: gcloud run jobs execute ${DAILY_JOB} --region ${REGION}."

policy_json "${PREFIX}: диск Cloud SQL ${SQL_INSTANCE} > ${DISK_RATIO}" \
  "Диск Cloud SQL ${SQL_INSTANCE} заповнено понад ${DISK_RATIO}. Перевірте storage-auto-increase і ліміт (gcloud sql instances describe ${SQL_INSTANCE}), великі таблиці (audit_log, security_events)." \
  "{
    \"displayName\": \"Заповнення диска\",
    \"conditionThreshold\": {
      \"filter\": \"metric.type=\\\"cloudsql.googleapis.com/database/disk/utilization\\\" AND resource.type=\\\"cloudsql_database\\\" AND resource.label.database_id=\\\"${PROJECT_ID}:${SQL_INSTANCE}\\\"\",
      \"aggregations\": [{ \"alignmentPeriod\": \"300s\", \"perSeriesAligner\": \"ALIGN_MEAN\" }],
      \"comparison\": \"COMPARISON_GT\", \"thresholdValue\": ${DISK_RATIO}, \"duration\": \"600s\",
      \"trigger\": { \"count\": 1 }
    }
  }" >"$TMP/sql-disk.json"
policy "${PREFIX}: диск Cloud SQL ${SQL_INSTANCE} > ${DISK_RATIO}" "$TMP/sql-disk.json"

say "Метрика з логів ${LOG_METRIC}: помилки щоденної задачі"
LOG_FILTER="resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"${DAILY_JOB}\" AND severity>=ERROR"
if [ -n "$DAILY_LOG_EXCLUDE" ]; then
  LOG_FILTER="${LOG_FILTER} AND NOT jsonPayload.message:\"${DAILY_LOG_EXCLUDE}\""
fi
if exists gcloud logging metrics describe "$LOG_METRIC"; then
  gcloud logging metrics update "$LOG_METRIC" --log-filter="$LOG_FILTER" \
    --description="Помилки в логах щоденної задачі ${DAILY_JOB}" >/dev/null
else
  gcloud logging metrics create "$LOG_METRIC" --log-filter="$LOG_FILTER" \
    --description="Помилки в логах щоденної задачі ${DAILY_JOB}" >/dev/null
fi
echo "  ${LOG_FILTER}"

policy_json "${PREFIX}: помилки в логах щоденної задачі ${DAILY_JOB}" \
  "Щоденна задача завершилась, але окремий крок дав помилку (лист не надіслано, картку не знеособлено, укази не прочитано…). Logs Explorer: $(json_escape "$LOG_FILTER")" \
  "{
    \"displayName\": \"Рядки severity ≥ ERROR\",
    \"conditionThreshold\": {
      \"filter\": \"metric.type=\\\"logging.googleapis.com/user/${LOG_METRIC}\\\" AND resource.type=\\\"cloud_run_job\\\"\",
      \"aggregations\": [{ \"alignmentPeriod\": \"600s\", \"perSeriesAligner\": \"ALIGN_DELTA\",
        \"crossSeriesReducer\": \"REDUCE_SUM\", \"groupByFields\": [\"resource.label.job_name\"] }],
      \"comparison\": \"COMPARISON_GT\", \"thresholdValue\": 0, \"duration\": \"0s\",
      \"trigger\": { \"count\": 1 }
    }
  }" >"$TMP/daily-log.json"
policy "${PREFIX}: помилки в логах щоденної задачі ${DAILY_JOB}" "$TMP/daily-log.json"

say "Готово"
cat <<TXT
  1. Підтвердіть адресу ${ALERT_EMAIL}, якщо Google надіслав лист підтвердження.
  2. Перевірка доступності: Monitoring → Uptime checks → «${UPTIME_NAME}» — за 10 хв має бути зеленою.
     Якщо червона з 403 — фаєрвол (див. ARMOR_POLICY у заголовку скрипта).
  3. Пробний лист: Monitoring → Alerting → Edit notification channels → «Send test notification».
  4. Перевірку відновлення з бекапу (раз на квартал) — за чек-листом у docs/DEPLOYMENT.md, «Моніторинг і алерти».
TXT
