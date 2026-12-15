#!/usr/bin/env bash
# =============================================================================
# Moves «Військовий облік» (deploy-api.yml + App Hosting) into a new Google Cloud project — e.g. one under the
# organization of the company — without losing a row, a document or the encryption keys.
# docs/DEPLOYMENT.md «Перенесення в новий проєкт» — the whole runbook, with the maintenance window.
#
# Each phase runs separately, in this order:
#   PHASE=preflight  read-only: access to both projects, billing and organization policies of the new one
#   PHASE=keys       copies the secrets that must stay the same (encryption keys first) — BEFORE bootstrap.sh
#     … then by hand: bootstrap.sh and App Hosting in the new project (printed by this phase)
#   PHASE=documents  copies the bucket of the signed documents (again at switch, for what came meanwhile)
#   PHASE=freeze     maintenance window: the old frontend can no longer call the old API, old schedules paused
#   PHASE=export     SQL export of the old instance into gs://$DUMP_BUCKET/sql-move/ (the OLD project)
#   PHASE=import     that file into the new instance
#   PHASE=verify     row counts in both copies — a Cloud Run job in the new project; numbers only
#   PHASE=switch     verify again, copy the documents again, then the GitHub variables → the new project
#   PHASE=unfreeze   the move is called off before switch: the old app works again as before
#   PHASE=rollback   after switch: GitHub variables back, the new app frozen, the old one unfrozen
#   PHASE=cleanup    delete the dump (personal data), the verify job and the grants between the projects
#
# Run (signed in to gcloud with an account that has Owner in BOTH projects; gh signed in):
#   OLD_PROJECT_ID=accounting-project-1aecf NEW_PROJECT_ID=<new> PHASE=preflight ./infra/move-project.sh
#
# Idempotent: a phase run again skips what is already done.
# Never prints a password, a key or another secret value. Never copies the dump out of Google Cloud.
# Never stops or deletes the old instance or the old project — it prints how to do that by hand.
# =============================================================================
set -euo pipefail

: "${OLD_PROJECT_ID:?Вкажіть OLD_PROJECT_ID (поточний проєкт)}"
: "${NEW_PROJECT_ID:?Вкажіть NEW_PROJECT_ID (новий проєкт в організації)}"
: "${PHASE:?Вкажіть PHASE: preflight, keys, documents, freeze, export, import, verify, switch, unfreeze, rollback або cleanup}"
[ "$OLD_PROJECT_ID" != "$NEW_PROJECT_ID" ] || { echo "OLD_PROJECT_ID і NEW_PROJECT_ID однакові" >&2; exit 1; }
REGION="${REGION:-us-east4}"
OLD_INSTANCE="${OLD_INSTANCE:-military-registry-db-us}"
NEW_INSTANCE="${NEW_INSTANCE:-military-registry-db-micro}"  # bootstrap.sh's default
OLD_DOCS_BUCKET="${OLD_DOCS_BUCKET:-${OLD_PROJECT_ID}-mr-docs-us}"
NEW_DOCS_BUCKET="${NEW_DOCS_BUCKET:-${NEW_PROJECT_ID}-mr-docs-us}"
# The dump lies in the OLD project: the new organization usually allows IAM members from its own domain only
# (iam.allowedPolicyMemberDomains), so the old instance could not be given access to a bucket of the new project
DUMP_BUCKET="${DUMP_BUCKET:-${OLD_PROJECT_ID}-mr-sql-move}"
APP_DOMAIN="${APP_DOMAIN:-}"              # own domain of the frontend; empty — the *.hosted.app address
EXPORT_FILE="${EXPORT_FILE:-}"            # import: this file instead of the newest export
FORCE_LIVE_EXPORT="${FORCE_LIVE_EXPORT:-0}" # 1 — export without freeze (the dry run only)
FORCE="${FORCE:-0}"                       # cleanup while the old instance still exists
GITHUB_REPO="${GITHUB_REPO:-andrii2706/people-accounting}"
GH_ENV="${GH_ENV:-production}"
DB_NAME="military"
DB_USER="api"
API_SERVICE="military-registry-api"
APPHOSTING_BACKEND="people-accounting"
AR_REPO="military-registry"
VERIFY_JOB="military-registry-sql-verify"
OLD_URL_SECRET="OLD_DATABASE_URL_MOVE"  # temporary, in the new project — see copy_old_db_url
SCHEDULES=(military-registry-daily military-registry-hr-sync)
FOLDER="gs://${DUMP_BUCKET}/sql-move/"
# must be byte for byte the same in the new project: without them the copied data cannot be read
KEY_SECRETS=(DATA_ENCRYPTION_KEY BLIND_INDEX_KEY)
# copied when they exist (otherwise bootstrap.sh creates new ones / the mail stays off)
OTHER_SECRETS=(JWT_SECRET ADMIN_PASSWORD SMTP_URL ACCESS_SMTP_URL GITHUB_PACKAGES_TOKEN)

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
warn() { printf '  \033[1;33m⚠ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }
exists() { "$@" >/dev/null 2>&1; }
og() { gcloud --project "$OLD_PROJECT_ID" "$@"; }  # the old project
ng() { gcloud --project "$NEW_PROJECT_ID" "$@"; }  # the new project
project_number() { gcloud projects describe "$1" --format='value(projectNumber)'; }
api_sa() { echo "mr-api@$1.iam.gserviceaccount.com"; }
web_sa() { echo "firebase-app-hosting-compute@$1.iam.gserviceaccount.com"; }
conn() { echo "$1:${REGION}:$2"; } # <project> <instance>

# secret_points_to <og|ng> <secret> <version> <project> <instance> — the connection string goes to that instance.
# The value stays in a local variable: never printed.
secret_points_to() {
  local value socket
  value="$("$1" secrets versions access "$3" --secret "$2" 2>/dev/null)" || return 1
  socket="/cloudsql/$(conn "$4" "$5")"
  [[ "$value" == *"$socket" || "$value" == *"$socket&"* ]]
}

# newest enabled version of the old DATABASE_URL that goes to the old instance (its number)
old_db_version() {
  local v
  for v in $(og secrets versions list DATABASE_URL --filter=state=ENABLED --sort-by=~createTime \
    --format='value(name.basename())'); do
    if secret_points_to og DATABASE_URL "$v" "$OLD_PROJECT_ID" "$OLD_INSTANCE"; then echo "$v"; return 0; fi
  done
  return 1
}

# <og|ng> <project> — the frontend of that project may call its API (i.e. not frozen)
frontend_has_access() {
  [ -n "$("$1" run services get-iam-policy "$API_SERVICE" --region "$REGION" \
    --flatten='bindings[].members' \
    --filter="bindings.role=roles/run.invoker AND bindings.members=serviceAccount:$(web_sa "$2")" \
    --format='value(bindings.members)' 2>/dev/null)" ]
}

freeze_project() { # <og|ng> <project>
  if exists "$1" run services describe "$API_SERVICE" --region "$REGION"; then
    if frontend_has_access "$1" "$2"; then
      "$1" run services remove-iam-policy-binding "$API_SERVICE" --region "$REGION" \
        --member="serviceAccount:$(web_sa "$2")" --role=roles/run.invoker --quiet >/dev/null
    fi
    echo "  • $2: фронтенд не може викликати API"
  fi
  local job
  for job in "${SCHEDULES[@]}"; do
    if [ "$("$1" scheduler jobs describe "$job" --location "$REGION" --format='value(state)' 2>/dev/null)" = ENABLED ]; then
      "$1" scheduler jobs pause "$job" --location "$REGION" --quiet >/dev/null
      echo "  • $2: розклад $job — на паузі"
    fi
  done
}

unfreeze_project() { # <og|ng> <project>
  "$1" run services add-iam-policy-binding "$API_SERVICE" --region "$REGION" \
    --member="serviceAccount:$(web_sa "$2")" --role=roles/run.invoker --quiet >/dev/null
  echo "  • $2: фронтенд знову викликає API"
  resume_schedules "$1" "$2"
}

sql_sa() { "$1" sql instances describe "$2" --format='value(serviceAccountEmailAddress)'; } # <og|ng> <instance>

wait_sql_operation() { # <og|ng> <operation> <what>
  "$1" sql operations wait "$2" --timeout=unlimited >/dev/null ||
    die "$3: операція $2 не вдалася — gcloud sql operations describe $2"
}

ensure_dump_bucket() {
  if ! exists og storage buckets describe "gs://$DUMP_BUCKET"; then
    og storage buckets create "gs://$DUMP_BUCKET" --location="$REGION" \
      --uniform-bucket-level-access --public-access-prevention --default-storage-class=STANDARD
    # a safety net: a forgotten dump goes by itself after 30 days (cleanup deletes it earlier)
    local rules; rules="$(mktemp)"
    echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' > "$rules"
    og storage buckets update "gs://$DUMP_BUCKET" --lifecycle-file="$rules" >/dev/null
    rm -f "$rules"
    echo "  • gs://$DUMP_BUCKET — створено (без публічного доступу, файли видаляються через 30 днів)"
  fi
  [ -z "$(og storage buckets describe "gs://$DUMP_BUCKET" --format='value(retention_policy)')" ] ||
    die "gs://$DUMP_BUCKET має retention — дамп з персональними даними звідти не видалити. Вкажіть інший DUMP_BUCKET."
  exists og storage managed-folders describe "$FOLDER" || og storage managed-folders create "$FOLDER" >/dev/null
}

grant_folder() { # <service account> <role> — on the folder sql-move/ only, not the whole bucket
  og storage managed-folders add-iam-policy-binding "$FOLDER" --member="serviceAccount:$1" --role="$2" >/dev/null
}

newest_export() { # no match is not an error here (set -e would end the script silently)
  { og storage ls "${FOLDER}military-*.sql.gz" 2>/dev/null || true; } | sort | tail -n 1
}

object_count() { # <bucket>
  { gcloud storage ls --recursive "gs://$1/**" 2>/dev/null || true; } | grep -c '^gs://' || true
}

copy_documents() {
  exists ng storage buckets describe "gs://$NEW_DOCS_BUCKET" ||
    die "Бакета gs://$NEW_DOCS_BUCKET немає — спершу bootstrap.sh у новому проєкті"
  say "Підписані документи: gs://$OLD_DOCS_BUCKET → gs://$NEW_DOCS_BUCKET"
  # never deletes or overwrites in the target (it is write-once): only what is not there yet is copied
  gcloud storage rsync "gs://$OLD_DOCS_BUCKET" "gs://$NEW_DOCS_BUCKET" --recursive --no-clobber
  local old_n new_n
  old_n="$(object_count "$OLD_DOCS_BUCKET")"
  new_n="$(object_count "$NEW_DOCS_BUCKET")"
  echo "  • файлів: старий $old_n, новий $new_n"
  [ "$new_n" -ge "$old_n" ] || return 1
}

# the GitHub variables of a deployment in <project> (the same names bootstrap.sh prints)
set_github_vars() { # <project> <instance> <docs bucket> <app origin>
  local num names name value scope
  num="$(project_number "$1")"
  names="$(gh variable list -R "$GITHUB_REPO" --env "$GH_ENV" --json name --jq '.[].name' 2>/dev/null || true)"
  while IFS='=' read -r name value; do
    scope=()
    if printf '%s\n' "$names" | grep -qx "$name"; then scope=(--env "$GH_ENV"); fi
    echo "  • $name: $(gh variable get "$name" -R "$GITHUB_REPO" ${scope[@]+"${scope[@]}"} 2>/dev/null || echo '—') → $value"
    gh variable set "$name" -R "$GITHUB_REPO" ${scope[@]+"${scope[@]}"} --body "$value"
  done <<EOF
GCP_PROJECT_ID=$1
GCP_REGION=$REGION
GCP_WIF_PROVIDER=projects/${num}/locations/global/workloadIdentityPools/github/providers/github-oidc
GCP_DEPLOY_SA=mr-github-deployer@$1.iam.gserviceaccount.com
GCP_API_SA=$(api_sa "$1")
GCP_SQL_INSTANCE=$(conn "$1" "$2")
GCP_BUCKET=$3
GCP_WEB_SA=$(web_sa "$1")
APP_ORIGIN=$4
EOF
}

origin_of() { # <project>
  if [ -n "$APP_DOMAIN" ]; then echo "https://$APP_DOMAIN"; else echo "https://${APPHOSTING_BACKEND}--$1.${REGION}.hosted.app"; fi
}

# The grants the verify job of the NEW project needs on the OLD one. All of them are set on resources of the
# old project (outside the organization), so the policies of the new organization do not stand in the way.
cross_grants() { # add|remove
  local verb="$1-iam-policy-binding" new_num
  new_num="$(project_number "$NEW_PROJECT_ID")"
  og artifacts repositories "$verb" "$AR_REPO" --location "$REGION" \
    --member="serviceAccount:service-${new_num}@serverless-robot-prod.iam.gserviceaccount.com" \
    --role=roles/artifactregistry.reader >/dev/null
  og projects "$verb" "$OLD_PROJECT_ID" --member="serviceAccount:$(api_sa "$NEW_PROJECT_ID")" \
    --role=roles/cloudsql.client --condition=None >/dev/null
}

# The old connection string as a temporary secret of the NEW project, for the verify job only (a reference to a
# secret of another project is not documented for Cloud Run jobs). cleanup deletes it.
copy_old_db_url() { # <version of the old DATABASE_URL>
  if ! secret_points_to ng "$OLD_URL_SECRET" latest "$OLD_PROJECT_ID" "$OLD_INSTANCE"; then
    if exists ng secrets describe "$OLD_URL_SECRET"; then
      og secrets versions access "$1" --secret DATABASE_URL |
        ng secrets versions add "$OLD_URL_SECRET" --data-file=- >/dev/null || return 1
    else
      og secrets versions access "$1" --secret DATABASE_URL |
        ng secrets create "$OLD_URL_SECRET" --replication-policy=user-managed --locations="$REGION" \
          --data-file=- >/dev/null || return 1
    fi
  fi
  ng secrets add-iam-policy-binding "$OLD_URL_SECRET" --member="serviceAccount:$(api_sa "$NEW_PROJECT_ID")" \
    --role=roles/secretmanager.secretAccessor >/dev/null
}

resume_schedules() { # <og|ng> <project>
  local job
  for job in "${SCHEDULES[@]}"; do
    if [ "$("$1" scheduler jobs describe "$job" --location "$REGION" --format='value(state)' 2>/dev/null)" = PAUSED ]; then
      "$1" scheduler jobs resume "$job" --location "$REGION" --quiet >/dev/null
      echo "  • $2: розклад $job — знову працює"
    fi
  done
}

# compare-counts from the image the OLD API runs now (it must contain dist/database/compare-counts.js —
# merge + deploy first), in the new project, with both instances attached.
# Called inside «if»/«||», where set -e is off: every step that can fail returns by itself, so an old
# successful execution can never be taken for this one.
run_verify() {
  local old_version image execution log status
  old_version="$(old_db_version)" ||
    die "У старому DATABASE_URL немає увімкненої версії з інстансом $OLD_INSTANCE"
  secret_points_to ng DATABASE_URL latest "$NEW_PROJECT_ID" "$NEW_INSTANCE" ||
    die "DATABASE_URL нового проєкту не вказує на $NEW_INSTANCE — спершу bootstrap.sh у новому проєкті"
  image="$(og run services describe "$API_SERVICE" --region "$REGION" \
    --format='value(spec.template.spec.containers[0].image)')" || return 1
  [ -n "$image" ] || die "Не знайшов образ старого сервісу $API_SERVICE"

  say "Порівняння кількості рядків: $OLD_INSTANCE (старий проєкт, версія DATABASE_URL $old_version) і $NEW_INSTANCE"
  cross_grants add || return 1
  copy_old_db_url "$old_version" || return 1
  ng run jobs deploy "$VERIFY_JOB" --image "$image" --region "$REGION" \
    --service-account "$(api_sa "$NEW_PROJECT_ID")" \
    --set-cloudsql-instances "$(conn "$OLD_PROJECT_ID" "$OLD_INSTANCE"),$(conn "$NEW_PROJECT_ID" "$NEW_INSTANCE")" \
    --set-secrets "OLD_DATABASE_URL=${OLD_URL_SECRET}:latest,NEW_DATABASE_URL=DATABASE_URL:latest" \
    --command node --args dist/database/compare-counts.js \
    --max-retries 0 --task-timeout 10m --quiet >/dev/null || return 1
  execution="$(ng run jobs execute "$VERIFY_JOB" --region "$REGION" --async \
    --format='value(metadata.name)')" || return 1
  [ -n "$execution" ] || return 1
  for _ in $(seq 1 120); do # up to 10 minutes
    [ -n "$(ng run jobs executions describe "$execution" --region "$REGION" \
      --format='value(status.completionTime)')" ] && break
    sleep 5
  done
  # the logs arrive a few seconds after the job ends
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    log="$(ng logging read "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"${VERIFY_JOB}\" AND labels.\"run.googleapis.com/execution_name\"=\"${execution}\"" \
      --freshness=1h --order=asc --format='value(textPayload)' 2>/dev/null || true)"
    [[ "$log" == *MATCH* || "$log" == *failed* ]] && break
    sleep 5
  done
  printf '%s\n' "${log:-(журнал ще не надійшов: gcloud run jobs executions describe $execution --region $REGION --project $NEW_PROJECT_ID)}" | sed 's/^/  /'
  status="$(ng run jobs executions describe "$execution" --region "$REGION" \
    --format='value(status.succeededCount)')" || return 1
  [ "$status" = "1" ]
}

print_old_project_steps() {
  cat <<EOF

  Старий проєкт $OLD_PROJECT_ID скрипт не зупиняє й не видаляє. Вручну, коли застосунок працює в новому:
    • одразу — зупинити старий інстанс (диск і бекапи лишаються):
        gcloud sql instances patch $OLD_INSTANCE --activation-policy=NEVER --project $OLD_PROJECT_ID
    • через 7 днів без проблем — PHASE=cleanup з FORCE=1 (дамп), потім закрити проєкт
      (Console → IAM & Admin → Settings → Shut down; 30 днів його ще можна відновити, далі — НЕЗВОРОТНО,
      разом з базою, бекапами і бакетом документів). Якщо retention бакета документів було заблоковано
      (--lock-retention-period), Google не дасть закрити проєкт, доки не мине строк.
    • старий бекенд App Hosting і білінг-акаунт з особистою карткою — після закриття проєкту.
EOF
}

case "$PHASE" in
preflight)
  say "Обліковий запис gcloud: $(gcloud config get-value account 2>/dev/null)"
  for p in "$OLD_PROJECT_ID" "$NEW_PROJECT_ID"; do
    exists gcloud projects describe "$p" || die "Немає доступу до проєкту $p з цього облікового запису"
    echo "  • $p — доступ є (номер $(project_number "$p"))"
  done
  echo "  • батьківський ресурс нового проєкту: $(gcloud projects describe "$NEW_PROJECT_ID" --format='value(parent.type,parent.id)')"
  say "Білінг нового проєкту"
  billing="$(gcloud billing projects describe "$NEW_PROJECT_ID" --format='value(billingEnabled,billingAccountName)' 2>/dev/null || true)"
  echo "  • ${billing:-не вдалося прочитати}"
  [[ "$billing" == True* ]] || warn "білінг не увімкнено — Cloud SQL не створиться"
  say "Політики організації, що діють на новий проєкт"
  policies="$(gcloud resource-manager org-policies list --project "$NEW_PROJECT_ID" --format='value(constraint)' 2>/dev/null || true)"
  printf '%s\n' "${policies:-  (немає явних або не вдалося прочитати)}" | sed 's/^/  /'
  if [[ "$policies" == *sql.restrictPublicIp* ]]; then
    warn "sql.restrictPublicIp: bootstrap.sh створює інстанс з публічною IP (без authorized networks, лише конектор) —"
    warn "адміністратор організації має зробити виняток для проєкту, інакше інстанс не створиться"
  fi
  if [[ "$policies" == *iam.allowedPolicyMemberDomains* || "$policies" == *iam.managed.allowedPolicyMembers* ]]; then
    echo "  • обмеження доменів IAM: для перенесення враховано (дамп і права перевірки — у старому проєкті)"
    warn "але воно не пускає й службові агенти Google: bootstrap.sh (WIF для GitHub) або App Hosting можуть"
    warn "впасти на видачі ролі. Тоді адміністратор організації тимчасово знімає обмеження для проєкту,"
    warn "перезапуск bootstrap.sh / firebase apphosting — і обмеження назад. Усе це — до вікна обслуговування."
  fi
  say "Старий проєкт"
  exists og sql instances describe "$OLD_INSTANCE" || die "Немає інстансу $OLD_INSTANCE у $OLD_PROJECT_ID"
  for s in "${KEY_SECRETS[@]}"; do exists og secrets describe "$s" || die "Немає секрету $s у $OLD_PROJECT_ID"; done
  echo "  • інстанс $OLD_INSTANCE і ключі шифрування — на місці"
  exists og secrets describe OBLIK_DATABASE_URL_TCP &&
    warn "є OBLIK_DATABASE_URL_TCP (deploy-platform.yml) — платформу цей скрипт не переносить"
  say "Далі: PHASE=keys (до bootstrap.sh у новому проєкті!)"
  ;;

keys)
  ng services enable secretmanager.googleapis.com >/dev/null
  say "Секрети: $OLD_PROJECT_ID → $NEW_PROJECT_ID (значення не показуються)"
  for s in "${KEY_SECRETS[@]}" "${OTHER_SECRETS[@]}"; do
    required=""; [[ " ${KEY_SECRETS[*]} " == *" $s "* ]] && required=1
    if ! exists og secrets describe "$s"; then
      [ -z "$required" ] || die "Немає $s у старому проєкті"
      echo "  • $s — у старому проєкті немає, пропускаю"; continue
    fi
    if exists ng secrets describe "$s"; then
      old_value="$(og secrets versions access latest --secret "$s")"
      new_value="$(ng secrets versions access latest --secret "$s" 2>/dev/null || true)"
      same=""; [ "$old_value" = "$new_value" ] && same=1
      unset old_value new_value
      if [ -n "$same" ]; then echo "  • $s — вже скопійовано"; continue; fi
      if [ -n "$required" ]; then
        die "$s у новому проєкті ВІДРІЗНЯЄТЬСЯ (bootstrap.sh запустили раніше за keys?). У новому проєкті ще немає даних:
    gcloud secrets delete $s --project $NEW_PROJECT_ID   — і знову PHASE=keys"
      fi
      warn "$s — у новому проєкті інше значення, лишаю його"; continue
    fi
    og secrets versions access latest --secret "$s" |
      ng secrets create "$s" --replication-policy=user-managed --locations="$REGION" --data-file=- >/dev/null
    echo "  • $s — скопійовано"
  done
  say "Далі — вручну, у новому проєкті"
  cat <<EOF
  0. У репозиторії: .firebaserc → "default": "$NEW_PROJECT_ID" (Firebase CLI працюватиме з новим проєктом)
  1. PROJECT_ID=$NEW_PROJECT_ID GITHUB_REPO=$GITHUB_REPO ${APP_DOMAIN:+APP_DOMAIN=$APP_DOMAIN }./infra/bootstrap.sh
     (ключі вже є — bootstrap їх не змінить; створить db-f1-micro, бакет документів, SA, WIF, DATABASE_URL)
  2. firebase projects:addfirebase $NEW_PROJECT_ID
     firebase apphosting:backends:create --project $NEW_PROJECT_ID --location $REGION --backend $APPHOSTING_BACKEND
     (GitHub-репозиторій, root directory: frontend, гілка main)
     firebase apphosting:secrets:grantaccess GITHUB_PACKAGES_TOKEN --backend $APPHOSTING_BACKEND --project $NEW_PROJECT_ID
  3. PHASE=documents (перше копіювання документів), потім пробний прогін: PHASE=export з FORCE_LIVE_EXPORT=1,
     PHASE=import, PHASE=verify (див. docs/DEPLOYMENT.md)
EOF
  ;;

documents)
  copy_documents || die "У новому бакеті менше файлів, ніж у старому — перевірте вивід rsync"
  ;;

freeze)
  say "Вікно обслуговування: старий застосунок нічого не записує"
  freeze_project og "$OLD_PROJECT_ID"
  echo "  Зачекайте 2 хвилини (зміна прав IAM доходить не одразу), тоді PHASE=export."
  echo "  Скасувати до switch — PHASE=unfreeze."
  ;;

unfreeze)
  say "Повертаю старий застосунок"
  unfreeze_project og "$OLD_PROJECT_ID"
  ;;

export)
  if frontend_has_access og "$OLD_PROJECT_ID" && [ "$FORCE_LIVE_EXPORT" != 1 ]; then
    die "Старий API ще приймає запити — записи після експорту загубляться. Спершу PHASE=freeze (або FORCE_LIVE_EXPORT=1 для пробного прогону)."
  fi
  say "Експорт $OLD_INSTANCE → $FOLDER (у старому проєкті)"
  ensure_dump_bucket
  grant_folder "$(sql_sa og "$OLD_INSTANCE")" roles/storage.objectAdmin
  FILE="${FOLDER}military-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
  # --offload: a temporary instance does the dump, the old one is not loaded
  OP="$(og sql export sql "$OLD_INSTANCE" "$FILE" --database="$DB_NAME" --offload --async --format='value(name)')"
  wait_sql_operation og "$OP" "Експорт"
  echo "  • $FILE"
  og storage du "$FILE" --readable-sizes | awk '{print "  • розмір: " $1}'
  say "Далі: PHASE=import"
  ;;

import)
  FILE="${EXPORT_FILE:-$(newest_export)}"
  [ -n "$FILE" ] || die "У $FOLDER немає експорту — спершу PHASE=export"
  exists ng sql instances describe "$NEW_INSTANCE" || die "Немає $NEW_INSTANCE у новому проєкті — спершу bootstrap.sh"
  say "Імпорт $FILE → $NEW_INSTANCE (база $DB_NAME, користувач $DB_USER)"
  grant_folder "$(sql_sa ng "$NEW_INSTANCE")" roles/storage.objectViewer
  OP="$(ng sql import sql "$NEW_INSTANCE" "$FILE" --database="$DB_NAME" --user="$DB_USER" \
    --async --quiet --format='value(name)')"
  if ! ng sql operations wait "$OP" --timeout=unlimited >/dev/null; then
    echo "  Імпорт не вдався: gcloud sql operations describe $OP --project $NEW_PROJECT_ID"
    echo "  Імпорт іде лише в порожню базу. Після пробного прогону або збою — очистити копію (лише НОВИЙ проєкт):"
    echo "    gcloud sql databases delete $DB_NAME --instance $NEW_INSTANCE --project $NEW_PROJECT_ID"
    echo "    gcloud sql databases create $DB_NAME --instance $NEW_INSTANCE --project $NEW_PROJECT_ID"
    exit 1
  fi
  say "Готово. Далі: PHASE=verify"
  ;;

verify)
  if run_verify; then
    say "Копії однакові"
  else
    die "Копії різняться або перевірка не вдалася — НЕ перемикайте. Старий застосунок: PHASE=unfreeze."
  fi
  ;;

switch)
  frontend_has_access og "$OLD_PROJECT_ID" && die "Старий застосунок не заморожено — спершу PHASE=freeze, export, import, verify"
  exists ng iam workload-identity-pools providers describe github-oidc --location=global --workload-identity-pool=github ||
    die "У новому проєкті немає Workload Identity Federation — спершу bootstrap.sh"
  run_verify || die "Копії різняться — перемикання скасовано, нічого не змінено"
  copy_documents || die "Документи скопійовано не всі — перемикання скасовано, нічого не змінено"

  say "GitHub $GITHUB_REPO: змінні → новий проєкт (старі значення — у виводі, для rollback)"
  set_github_vars "$NEW_PROJECT_ID" "$NEW_INSTANCE" "$NEW_DOCS_BUCKET" "$(origin_of "$NEW_PROJECT_ID")"
  resume_schedules ng "$NEW_PROJECT_ID" # paused by an earlier rollback; the deploy does not resume them

  say "Далі — вручну"
  cat <<EOF
  1. GitHub → Actions → Deploy API → Run workflow: API, задачі й розклади з'являться в $NEW_PROJECT_ID,
     фронтенд нового проєкту отримає доступ до API.
  2. ${APP_DOMAIN:+Домен $APP_DOMAIN: Firebase Console → App Hosting ($NEW_PROJECT_ID) → Custom domains → DNS-записи
     (зі старого бекенда домен спершу прибрати). }Користувачі тепер відкривають $(origin_of "$NEW_PROJECT_ID")
  3. Одразу перевірка: вхід з кодом, картка працівника (розшифровані поля), список на дату, запис у журналі входів,
     підписаний лист відкривається; gcloud run jobs execute military-registry-daily --region $REGION --project $NEW_PROJECT_ID
     Щось не так → PHASE=rollback.
  4. PROJECT_ID=$NEW_PROJECT_ID … ./infra/monitoring.sh; бюджет 15 \$ на білінг-акаунті ТОВ.
EOF
  print_old_project_steps
  ;;

rollback)
  say "Повернення на $OLD_PROJECT_ID"
  freeze_project ng "$NEW_PROJECT_ID"
  set_github_vars "$OLD_PROJECT_ID" "$OLD_INSTANCE" "$OLD_DOCS_BUCKET" "${OLD_APP_ORIGIN:-$(origin_of "$OLD_PROJECT_ID")}"
  state="$(og sql instances describe "$OLD_INSTANCE" --format='value(settings.activationPolicy)')"
  [ "$state" != NEVER ] || og sql instances patch "$OLD_INSTANCE" --activation-policy=ALWAYS --quiet
  unfreeze_project og "$OLD_PROJECT_ID"
  cat <<EOF
  Старий застосунок працює зі старою базою; Deploy API не потрібен (старий сервіс не змінювався).
  ⚠ Записи, зроблені в новому проєкті після switch, у старій базі відсутні — їх переносять вручну.
EOF
  ;;

cleanup)
  if exists og sql instances describe "$OLD_INSTANCE" && [ "$FORCE" != 1 ]; then
    die "Старий інстанс ще існує, дамп — запасна копія на перехідний час. Через 7 днів без проблем — FORCE=1 PHASE=cleanup."
  fi
  say "Видалення дампу з персональними даними ($FOLDER)"
  if [ -n "$(newest_export)" ]; then og storage rm "${FOLDER}military-*.sql.gz"; else echo "  • файлів немає"; fi
  for target in "og $OLD_INSTANCE" "ng $NEW_INSTANCE"; do
    sa="$(sql_sa $target 2>/dev/null || true)"
    [ -n "$sa" ] || continue
    for role in roles/storage.objectAdmin roles/storage.objectViewer; do
      og storage managed-folders remove-iam-policy-binding "$FOLDER" \
        --member="serviceAccount:$sa" --role="$role" >/dev/null 2>&1 || true
    done
  done
  cross_grants remove 2>/dev/null || true
  echo "  • права нового проєкту на старий — знято"
  if exists ng run jobs describe "$VERIFY_JOB" --region "$REGION"; then
    ng run jobs delete "$VERIFY_JOB" --region "$REGION" --quiet
  fi
  # a copy of the old connection string (the old database password) — only the verify job needed it
  if exists ng secrets describe "$OLD_URL_SECRET"; then
    ng secrets delete "$OLD_URL_SECRET" --quiet
    echo "  • $OLD_URL_SECRET — видалено"
  fi
  ;;

*)
  die "Невідома PHASE=$PHASE"
  ;;
esac
