// The tutorial: four staged positions the player solves with their own taps.
// Each lesson names its one right move (`goal`). The texts describe these exact positions, and the
// rules engine gives the same result every time. Pit numbers in the text are 1–6 as the player sees them.

export const LESSONS = [
  {
    title: 'A first move',
    board: [1, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 2],
    stores: [15, 15],
    goal: 0,
    ask: 'Tap the single seed in the left-hand pit of your row.',
    wrong: 'Not that pit. Tap the pit that holds a single seed, on the left.',
    after: 'That seed moved one pit to the right and landed in pit 2, which was empty. A seed that lands in an empty pit ends your turn. Pit 3 was empty too, so there was nothing to take.',
  },
  {
    title: 'A relay',
    board: [1, 1, 2, 0, 1, 0, 3, 3, 0, 0, 0, 0],
    stores: [12, 13],
    goal: 0,
    ask: 'Find the seed whose last landing pit already has seeds, and whose next pit is full too.',
    wrong: 'Not that one. Look for a seed that lands in a pit with seeds, followed by another pit with seeds.',
    after: 'Your seed landed in pit 2, where seeds already sat. So the two seeds in pit 3 were lifted and sown on into pits 4 and 5. The last seed landed in pit 5, which was full, but pit 6 was empty, so your turn ended.',
  },
  {
    title: 'A capture',
    board: [1, 0, 4, 0, 0, 0, 3, 3, 3, 3, 3, 3],
    stores: [6, 7],
    goal: 0,
    ask: 'Find the seed that lands in an empty pit with seeds in the pit after it.',
    wrong: 'Not that one. Look for a seed that lands in an empty pit, with seeds just after it.',
    after: 'Your seed landed in pit 2, which was empty. The pit after it, pit 3, held 4 seeds. A seed that lands in an empty pit takes the next pit into your store, and that ends your turn. You took all 4.',
  },
  {
    title: 'Finishing a game',
    board: [0, 0, 0, 0, 1, 0, 3, 0, 0, 0, 0, 0],
    stores: [20, 12],
    goal: 4,
    ask: 'Your only seed is in pit 5. Tap it.',
    wrong: 'Tap your own pit that holds a seed. Empty pits and the far row cannot move.',
    after: 'Your seed landed in the empty pit 6 and captured the 3 seeds across from it. The far row is now empty, so the game ends. The one seed left on your side goes into your store: 24 to 12.',
  },
];

// Shows the lesson panel. `done` means the move has settled, so the explanation replaces the instruction.
export function showLesson(index, { done = false, hint = '' } = {}) {
  const lesson = LESSONS[index];
  document.getElementById('lesson-count').textContent = `Lesson ${index + 1} of ${LESSONS.length}`;
  document.getElementById('lesson-title').textContent = lesson.title;
  document.getElementById('lesson-text').textContent = done ? lesson.after : lesson.ask;
  setLessonHint(hint);
  const next = document.getElementById('lesson-next');
  next.hidden = !done;
  next.textContent = index === LESSONS.length - 1 ? 'Finish' : 'Next';
  document.getElementById('lesson').hidden = false;
  document.body.classList.add('learning');
}

export function setLessonHint(text) {
  document.getElementById('lesson-hint').textContent = text;
}

export function hideLesson() {
  document.getElementById('lesson').hidden = true;
  document.body.classList.remove('learning');
}
