import { DEFAULT_JUMP_CONFIG, initialJumpState, stepJump } from '@vibegg/platformer'

const player = document.querySelector('.player')
const result = document.querySelector('.result')
const choices = document.querySelectorAll('[data-time]')
const delayMs = 130
const gravity = 1350
let frame

function replay() {
  cancelAnimationFrame(frame)
  const coyoteMs = Number(document.querySelector('[data-time][aria-pressed=true]').dataset.time)
  const config = { ...DEFAULT_JUMP_CONFIG, coyoteMs }
  const jump = { pressed: false, pressedAtMs: null, held: false, released: false, cancelled: false }
  const edge = stepJump(initialJumpState(), { dtMs: 0, grounded: true, jump, vy: 0 }, config)
  const delay = delayMs / 1000
  const launch = stepJump(edge.state, {
    dtMs: delayMs,
    grounded: false,
    jump: { ...jump, pressed: true, held: true, pressedAtMs: delayMs },
    vy: gravity * delay,
  }, config)

  // Draw the rule's outcome in the 560 × 256 illustration, in slow motion.
  const start = performance.now()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  result.textContent = 'Replaying…'
  function tick(now) {
    const t = reduced ? 1 : Math.min(1, (now - start) / 1500 - 0.15)
    const x = 209 + 235 * 0.75 * t
    const air = t - delay
    let drop = gravity * Math.max(0, t) ** 2 / 2
    if (launch.launched && air >= 0) {
      drop = gravity * delay ** 2 / 2 + launch.vy * air + gravity * air ** 2 / 2
      if (x >= 339) drop = Math.min(0, drop)
    }
    const y = 190 + drop * 0.75
    player.style.left = x / 560 * 100 + '%'
    player.style.top = y / 256 * 100 + '%'
    if (t < 1 && y < 305) {
      frame = requestAnimationFrame(tick)
      return
    }
    if (!launch.launched) player.removeAttribute('style')
    result.textContent = launch.launched
      ? 'Landed with ' + (coyoteMs - delayMs) + ' ms to spare.'
      : 'Missed by ' + (delayMs - coyoteMs) + ' ms. Try 150 ms.'
  }
  tick(start)
}

for (const choice of choices) {
  choice.addEventListener('click', () => {
    for (const button of choices) button.setAttribute('aria-pressed', String(button === choice))
    replay()
  })
}
document.querySelector('#replay').addEventListener('click', replay)
