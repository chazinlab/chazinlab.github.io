// The home page's gallery: shows the next slide every few seconds, with a button to pause it and one per slide to
// show that slide. Progressive enhancement: without JavaScript the first slide shows, and the buttons stay hidden.
//
// It stops moving while the pointer is over it, while one of its buttons has the keyboard, while the tab is out of
// sight, and for good once paused. For someone who has asked for less motion it starts paused.
const EVERY = 6000; // milliseconds each slide shows for

const gallery = document.querySelector('.gallery');
if (gallery) {
  const place = gallery.querySelector('.gallery__slides');
  const slides = [...gallery.querySelectorAll('.gallery__slide')];
  const dots = [...gallery.querySelectorAll('.gallery__dot')];
  const pause = gallery.querySelector('.gallery__pause');

  let current = 0;
  let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let hovered = false;
  let focused = false;
  let timer;

  function show(i) {
    slides[current].classList.remove('is-current');
    dots[current].removeAttribute('aria-current');
    current = (i + slides.length) % slides.length;
    slides[current].classList.add('is-current');
    dots[current].setAttribute('aria-current', 'true');
  }

  /** Starts the wait for the next slide afresh, or stops it while anything above holds the gallery still. */
  function schedule() {
    clearTimeout(timer);
    const moving = !paused && !hovered && !focused && !document.hidden;
    // a slide that changes by itself is not read out; one chosen is
    place.setAttribute('aria-live', moving ? 'off' : 'polite');
    if (moving) timer = setTimeout(() => (show(current + 1), schedule()), EVERY);
  }

  function setPaused(value) {
    paused = value;
    pause.toggleAttribute('data-paused', paused);
    pause.setAttribute('aria-label', paused ? 'Play the slides' : 'Pause the slides');
    schedule();
  }

  pause.addEventListener('click', () => setPaused(!paused));
  dots.forEach((dot, i) => dot.addEventListener('click', () => (show(i), schedule())));
  gallery.addEventListener('pointerenter', () => ((hovered = true), schedule()));
  gallery.addEventListener('pointerleave', () => ((hovered = false), schedule()));
  gallery.addEventListener('focusin', () => ((focused = true), schedule()));
  gallery.addEventListener('focusout', (event) => {
    focused = gallery.contains(event.relatedTarget);
    schedule();
  });
  document.addEventListener('visibilitychange', schedule);

  gallery.querySelector('.gallery__controls').hidden = false;
  setPaused(paused);
}
