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
DIRS="amplify/data/guards amplify/data/lessons"
[ "${1:-}" = "folders" ] && DIRS="$DIRS amplify/data/folders"
CTX_DIR=$(mktemp -d)
trap 'rm -rf "$CTX_DIR"' EXIT

# a guest's new battle player (the guards' main case) and a teacher's lesson call
NOW=$(date +%s)
cat > "$CTX_DIR/guest.json" <<JSON
{ "arguments": { "input": { "id": "p1", "battleId": "b1", "name": "Lan", "score": 0, "hits": 0, "answeredIndex": -1, "expiresAt": $((NOW + 21600)) } },
  "identity": { "cognitoIdentityPoolId": "ap-southeast-1:pool", "cognitoIdentityId": "ap-southeast-1:guest", "cognitoIdentityAuthType": "unauthenticated" },
  "info": { "fieldName": "createBattlePlayer", "parentTypeName": "Mutation", "variables": {}, "selectionSetList": [] },
  "stash": { "awsAppsyncApiId": "evaluate" }, "source": null, "result": null, "prev": { "result": null } }
JSON
cat > "$CTX_DIR/teacher.json" <<JSON
{ "arguments": { "id": "w1", "input": { "id": "w1", "title": "Thử", "items": "[]", "version": 1 }, "lessonId": "w1", "folderId": null, "classIds": [], "action": "approve", "suggestionId": "s1", "revisionId": "r1" },
  "identity": { "sub": "t1", "username": "t1", "groups": ["teachers"], "claims": { "sub": "t1", "email": "gv@example.com", "cognito:groups": ["teachers"] } },
  "info": { "fieldName": "saveLesson", "parentTypeName": "Mutation", "variables": {}, "selectionSetList": [] },
  "stash": { "awsAppsyncApiId": "evaluate" }, "source": null, "result": null, "prev": { "result": null } }
JSON

for dir in $DIRS; do
  ctx="$CTX_DIR/teacher.json"
  [ "$dir" = "amplify/data/guards" ] && ctx="$CTX_DIR/guest.json"
  for file in "$dir"/*.js; do
    for fn in request response; do
      out=$(AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region "$REGION" \
        --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 \
        --code "file://$file" --context "file://$ctx" --function "$fn" \
        --query 'error.message' --output text 2>&1)
      [ "$out" = "None" ] && out=OK
      printf '%-45s %-9s %s\n' "$file" "$fn" "$out"
    done
  done
done
