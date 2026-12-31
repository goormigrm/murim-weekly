// 새 편 알림만 맡는다. 화면이나 파일을 쌓아 두지 않는다
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
// 서버는 "나왔다" 는 신호만 보낸다. 무엇이 나왔는지는 책장에서 읽는다
self.addEventListener('push', (e) => e.waitUntil((async () => {
  const books = await fetch('books/index.json?t=' + Date.now()).then((r) => r.json()).then((s) => s.books).catch(() => []), b = books[0]
  const before = books.find((x) => x.id === b.prequel)
  navigator.setAppBadge?.().catch(() => {}) // 홈 화면 아이콘에 점. 책장을 열면 지운다
  await self.registration.showNotification(b ? `${before ? `"${before.title}" 후속작` : '새 편'} "${b.title}"` : '주간강호에 새 편이 나왔습니다', {
    body: b?.logline ?? '', icon: 'app-192.png', tag: 'new', data: b ? `read.html?b=${b.id}` : './',
  })
})()))
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.openWindow(e.notification.data))
})
