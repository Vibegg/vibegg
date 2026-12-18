for (const button of document.querySelectorAll('.sample button')) {
  const block = button.closest('.sample')
  const code = block.querySelector('code')
  button.hidden = false
  button.setAttribute('aria-label', 'Copy ' + block.closest('details').querySelector('summary').textContent)
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent)
      button.textContent = 'Copied'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(code)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      button.textContent = 'Selected'
    }
    document.querySelector('.status').textContent = button.textContent
    setTimeout(() => { button.textContent = 'Copy' }, 2000)
  })
}
