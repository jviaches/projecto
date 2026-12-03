// Small progressive enhancements. The page works without any of this.
(() => {
  const REPO = 'jviaches/projecto';
  const root = document.documentElement;
  root.classList.add('js');

  // Reduced motion: swap the animated GIFs for still pictures
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const applyMotion = () => document.querySelectorAll('img[data-gif]').forEach((img) => {
    const gif = img.dataset.gif || (img.dataset.gif = img.getAttribute('src'));
    img.src = reduceMotion.matches ? img.dataset.still : gif;
  });
  document.querySelectorAll('img[data-gif]').forEach((img) => { img.dataset.gif = img.getAttribute('src'); });
  applyMotion();
  reduceMotion.addEventListener?.('change', applyMotion);

  // Reveal sections as they scroll into view
  const items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion.matches) {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach((el) => io.observe(el));
  } else {
    items.forEach((el) => el.classList.add('in'));
  }

  // Which computer is this?
  const ua = `${navigator.userAgentData?.platform || ''} ${navigator.platform || ''} ${navigator.userAgent || ''}`;
  const os = /android|iphone|ipad/i.test(ua) ? 'other' : /win/i.test(ua) ? 'windows' : /linux|x11/i.test(ua) ? 'linux' : 'other';

  const COPY = {
    windows: { name: 'Windows', icon: 'windows-logo', desc: 'Installer with automatic updates. It installs for your user, so no administrator rights are needed.', note: 'Windows may show a SmartScreen warning because the app is not code-signed yet. Choose More info, then Run anyway.', key: 'win-setup' },
    linux: { name: 'Linux', icon: 'linux-logo', desc: 'A single AppImage that updates itself. Make it executable and run it.', note: 'On newer Ubuntu releases install libfuse2 first: sudo apt install libfuse2', key: 'linux' },
    other: { name: 'Windows and Linux', icon: 'windows-logo', desc: 'Projecto has downloads for Windows and Linux. Pick the one for the computer you will use it on.', note: 'There is no macOS download yet. You can run it from source, as described in the README.', key: null },
  };
  const c = COPY[os];
  const panel = document.querySelector('[data-os-panel]');
  panel.querySelector('[data-os-name]').textContent = c.name;
  panel.querySelector('[data-os-icon] use').setAttribute('href', `#i-${c.icon}`);
  panel.querySelector('[data-os-desc]').textContent = c.desc;
  panel.querySelector('[data-os-note]').textContent = c.note;

  // Point the buttons at the newest release files, and show the version
  const setLinks = (assets, version) => {
    const find = (re) => assets.find((a) => re.test(a.name))?.browser_download_url;
    const urls = { 'win-setup': find(/Setup.*\.exe$/i), 'win-portable': find(/portable.*\.exe$/i), linux: find(/\.AppImage$/i) };
    document.querySelectorAll('[data-dl]').forEach((a) => {
      const key = a.dataset.dl === 'primary' ? c.key : a.dataset.dl;
      if (key && urls[key]) a.href = urls[key];
    });
    const line = document.getElementById('release-line');
    if (version) line.textContent = `Version ${version}. Free for Windows and Linux.`;
  };
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((rel) => setLinks(rel.assets || [], String(rel.tag_name || '').replace(/^v/, '')))
    .catch(() => {}); // the buttons already link to the releases page
})();
