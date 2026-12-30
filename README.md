# 주간강호

**[소설 읽으러 가기](https://goormigrm.github.io/murim-weekly/)** · [관리자 화면](https://murim-weekly.1117tkdrms.workers.dev/) (몇 사람이 얼마나 읽었는지, 누구나 볼 수 있음)

매주 토요일, 한 시간에 다 읽는 무협 판타지 소설 한 편. (오픈 기념으로 2027년 1월 2일까지는 날마다 한 편)
글은 Claude, 그림은 FLUX.2 klein 4B, 읽어 주는 목소리는 Qwen3-TTS 가 만듭니다.

이곳은 책을 팔거나 돈을 받지 않습니다.
소설과 그림과 소리에 저작권을 주장하지 않습니다(CC0 1.0). 누구나 읽고, 옮기고, 나누어도 됩니다.
다만 스트리머 철면수심의 이름과 캐릭터는 철면수심 님의 것이며, 허락을 받아 썼습니다. 글꼴(`docs/vendor`)은 저마다의 라이선스(OFL)를 따릅니다.

| 폴더 | 내용 |
|---|---|
| `docs/` | 사이트(GitHub Pages). `docs/books/<작품번호>/` 에 책 한 권씩 |
| `lore/` | 집필할 때 늘 곁에 두는 무협 자료집: 시대, 세력, 무공, 말씨, 소재, 집필 원칙, 문체 |
| `briefs/` | 어느 편을 정해진 주인공이나 소재로 쓰고 싶을 때 적는 주문서(`<작품번호>.md`) |
| `briefs/<작품번호>-그림.md` | 다른 PC 나 웹 그림 서비스에서 삽화를 그려 올 때 쓰는 지시문 |
| `notice/공지글-모음.md` | 게시판에 올릴 공지글과 사진 |
| `tools/weekly.py` | 기획, 설계, 집필, 비평, 다시 쓰기, 교정, 그림, 소리, 발행, 새 편 알림 |
| `tools/voice.py`, `tools/voice_gpu.py` | 낭독을 만들고 받아쓰기로 확인해 소리 서버에 올림. 목소리 본보기는 `tools/voice.wav`(AI 가 지어낸 목소리) |
| `tools/card.py` | 주소를 옮겨 붙였을 때 뜨는 미리보기 그림 |
| `tools/fonts.py` | 그 책에 나오는 글자만 담은 작은 글꼴을 만들어 빨리 열리게 함(발행할 때 저절로) |
| `tools/ink.cjs` | 첫 화면과 표지, 새 그림이 없는 자리의 수묵화를 코드로 그림 |
| `worker/` | 평, 별점, 후속작 바람, 읽은 양을 받고 새 편 알림을 보내는 서버와 관리자 화면(Cloudflare Workers) |
| `audio/` | 듣기 소리 파일을 내주는 곳(Cloudflare Workers). 파일은 저장소에 없음 |
| `systemd/` | 매주 토요일 새벽에 새 편을 쓰고 올리는 예약 |
| `tools/token.sh` | 예약이 쓸 Claude 장기 토큰을 받아 이 PC 에만 저장(1년마다) |

점검
- 파이프라인: `python3 tools/check.py`
- 서버: `worker/check.mjs` 첫 줄대로 띄우고 `node check.mjs`
- 화면: 사이트를 8080 에 띄우고 `node tools/e2e.cjs <그림 폴더> <작품번호>`
- 여는 속도: `node tools/speed.cjs <작품번호>` (휴대폰 회선 흉내)
- 눌러 보기: `node tools/cases.cjs <그림 폴더> <작품번호> [시험 이름 일부]` (단추, 목차, 밀기, 이어 읽기, 서버가 죽었을 때 등)
