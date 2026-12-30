#!/bin/bash
# 토요일 예약이 쓸 장기 토큰(1년)을 받아 ~/.config/murim-weekly.env 에 넣는다. 터미널에서 직접 돌린다
# 이 PC 전체가 아니라 예약에만 쓴다: 장기 토큰으로는 Remote Control 이 안 된다
set -u
PATH=$HOME/.local/bin:$PATH
out=$HOME/.config/murim-weekly.env

echo "1) 브라우저가 열리면 승인하세요. 끝나면 sk-ant-oat01- 로 시작하는 토큰이 화면에 나옵니다."
echo
claude setup-token
echo
pre=sk-ant-oat01-
clean=$(mktemp -d) # 저장된 로그인이 대신 쓰이지 않게 빈 설정으로 시험한다
saved=
for try in 1 2 3; do # 틀리게 붙여 넣어도 토큰을 새로 만들지 않고 다시 붙여 넣는다
  echo "2) 위에 나온 토큰을 복사해 여기 한 번만 붙여 넣고 Enter (화면에는 안 보입니다):"
  IFS= read -rs token || break
  while IFS= read -rs -t 1 more; do token+=$more; done # 줄이 나뉘어 복사돼도 잇는다
  token=$(tr -d '[:space:]' <<< "$token")
  if [[ $token == *$pre* ]]; then token=${token#*$pre}; token=$pre${token%%$pre*}; fi # 두 번 붙여 넣었으면 하나만
  echo "   받은 글자 ${#token}자 (보통 108자)"
  if ! [[ $token =~ ^$pre[A-Za-z0-9_-]{60,}$ ]]; then
    echo "   토큰 모양이 아닙니다."
    continue
  fi
  echo "3) 이 토큰만으로 되는지 봅니다."
  if answer=$(cd "$clean" && CLAUDE_CONFIG_DIR=$clean CLAUDE_CODE_OAUTH_TOKEN=$token claude -p --model haiku --tools "" --no-session-persistence "네 라고만 답해" 2>&1 < /dev/null); then
    saved=1
    break
  fi
  echo "   토큰으로 부르지 못했습니다: ${answer//$token/(토큰)}"
done
if [ -z "$saved" ]; then
  echo "저장하지 않았습니다. 처음부터 다시 돌려 주세요."
  exit 1
fi
(umask 077; echo "CLAUDE_CODE_OAUTH_TOKEN=$token" > "$out")
echo "됐습니다. 넣은 곳: $out ($(date -d '+1 year' +%Y-%m-%d) 무렵까지)"
