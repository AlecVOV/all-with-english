#!/usr/bin/env bash
# Run every APPSYNC_JS resolver file through AppSync's real runtime + linter
# (aws appsync evaluate-code). Reads nothing from DynamoDB and writes
# nothing: AppSync only runs the code against the small contexts below.
#
#   cd word-rain && bash scripts/evaluate-resolvers.sh            # guards + lessons
#   cd word-rain && bash scripts/evaluate-resolvers.sh folders    # also amplify/data/folders
#
# How to read the output (one line per file and function):
#   OK                    the code ran
#   <business message>    e.g. "Không tìm thấy bài", "Unauthorized": also fine, the
#                         context is minimal on purpose
#   anything about syntax, "lint", "not supported", "Unexpected token", a for(;;)/++
#                         → must be fixed before merging (the deploy would fail, see PR #15)
set -u
REGION=ap-southeast-1
# the answers are Vietnamese: without this, aws.exe on Windows fails to print them ('charmap' codec)
export PYTHONIOENCODING=UTF-8 PYTHONUTF8=1
DIRS="amplify/data/guards amplify/data/lessons"
[ "${1:-}" = "folders" ] && DIRS="$DIRS amplify/data/folders"
CTX_DIR=$(mktemp -d)
trap 'rm -rf "$CTX_DIR"' EXIT
# Git Bash on Windows: aws.exe needs C:/… paths, and does not get /tmp/… converted inside file://
CTX_PATH="$CTX_DIR"
command -v cygpath >/dev/null 2>&1 && CTX_PATH=$(cygpath -m "$CTX_DIR")

# a guest's new battle player (the guards' main case) and a teacher's lesson call
NOW=$(date +%s)
cat > "$CTX_DIR/guest.json" <<JSON
{ "arguments": { "input": { "id": "p1", "battleId": "b1", "name": "Lan", "score": 0, "hits": 0, "answeredIndex": -1, "expiresAt": $((NOW + 21600)) } },
  "identity": { "cognitoIdentityPoolId": "ap-southeast-1:pool", "cognitoIdentityId": "ap-southeast-1:guest", "cognitoIdentityAuthType": "unauthenticated" },
  "info": { "fieldName": "createBattlePlayer", "parentTypeName": "Mutation", "variables": {}, "selectionSetList": [] },
  "stash": { "awsAppsyncApiId": "evaluate" }, "source": null, "result": null, "prev": { "result": null } }
JSON
# a teacher's lesson call (AppSync hands AWSJSON arguments over parsed): 150 words (evaluate-code takes at most 28 000 characters of context) with Vietnamese meanings, so the size check (non-ASCII count) really runs
node -e '
const items = Array.from({ length: 150 }, (_, i) => ({ id: "w" + i, term: "word" + i, meaning: "nghĩa tiếng Việt số " + i, pos: i % 2 ? "noun" : null }));
const ctx = {
  arguments: { id: "w1", title: "Thử", items: items, expectedVersion: 1, folderId: null, classIds: [], decision: "approve", revisionId: "r1", creatorName: "GV", editorName: "GV", reviewerName: "GV" },
  identity: { sub: "t1", username: "t1", groups: ["teachers"], claims: { sub: "t1", email: "gv@test.invalid", "cognito:groups": ["teachers"] } },
  info: { fieldName: "saveLesson", parentTypeName: "Mutation", variables: {}, selectionSetList: [] },
  stash: {
    awsAppsyncApiId: "evaluate", folders: {}, folder: { id: "f1", owner: "t1", classIds: [] }, requested: [], old: [], lookUp: [], owners: {},
    before: { id: "w1", title: "Thử", items: items.slice(0, 50), wordCount: 50, version: 1, status: "pending", createdBySub: "t1" },
    revision: { id: "r1", lessonId: "w1", action: "edit", before: { title: "Thử", items: items.slice(0, 50) }, after: { title: "Thử", items: items.slice(0, 60) } },
  },
  source: null, result: null, prev: { result: null },
};
process.stdout.write(JSON.stringify(ctx));
' > "$CTX_DIR/teacher.json"

# (round 10) a signed-in student's progress (UserProfile): modelGuard's size check on a parsed AWSJSON with Vietnamese text
node -e '
const progress = { v: 3, savedAt: "2026-12-16T00:00:00.000Z", settingsAt: null, data: { "wordrain:student": JSON.stringify({ v: 2, name: "Lan Anh Nguyễn" }), "wordrain:history": JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ at: "2026-12-16T00:00:00.000Z", wordSetId: "w" + i, title: "Bài số " + i, points: 10 }))) } };
const ctx = {
  arguments: { input: { id: "u1", profile: progress } },
  identity: { sub: "u1", username: "u1", claims: { sub: "u1" } },
  info: { fieldName: "updateUserProfile", parentTypeName: "Mutation", variables: {}, selectionSetList: [] },
  stash: { awsAppsyncApiId: "evaluate" }, source: null, result: null, prev: { result: null },
};
process.stdout.write(JSON.stringify(ctx));
' > "$CTX_DIR/profile.json"
out=$(AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region "$REGION" \
  --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 \
  --code "file://amplify/data/guards/modelGuard.js" --context "file://$CTX_PATH/profile.json" --function request \
  --query 'error.message' --output text 2>&1)
[ "$out" = "None" ] && out=OK
printf '%-45s %-9s %s\n' "modelGuard.js (updateUserProfile)" "request" "$out"

for dir in $DIRS; do
  ctx="$CTX_PATH/teacher.json"
  [ "$dir" = "amplify/data/guards" ] && ctx="$CTX_PATH/guest.json"
  for file in "$dir"/*.js; do
    for fn in request response; do
      out=$(AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region "$REGION" \
        --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 \
        --code "file://$file" --context "file://$ctx" --function "$fn" \
        --query 'error.message' --output text 2>&1)
      [ "$out" = "None" ] && out=OK
      printf '%-45s %-9s %s\n' "$file" "$fn" "$out"
      # SHOW=saveLesson bash scripts/evaluate-resolvers.sh: also print what that file's request returns
      if [ -n "${SHOW:-}" ] && [ "$fn" = request ] && [ "$(basename "$file" .js)" = "$SHOW" ]; then
        AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region "$REGION" \
          --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 \
          --code "file://$file" --context "file://$ctx" --function request \
          --query 'evaluationResult' --output text 2>&1
      fi
    done
  done
done
