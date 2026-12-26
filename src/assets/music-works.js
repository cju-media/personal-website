// Shared by the Originals, Arrangements and Media Scores lists and by each
// work's page: the glitching titles and buttons, the tag filter, and the
// pop-up that shows a work on top of its list.
(function() {
    const fontClasses = ['font1', 'font2', 'font3', 'font4', 'font5', 'font6'];
    const colors = ['#2F4F4F', '#4B0082', '#8B0000', '#000080', '#556B2F', '#8B4513', '#2E0854', '#191970'];
    const katakanaMap = {
        'A': 'ア', 'B': 'ブ', 'C': 'ク', 'D': 'デ', 'E': 'エ',
        'F': 'フ', 'G': 'グ', 'H': 'ハ', 'I': 'イ', 'J': 'ジ',
        'K': 'ケ', 'L': 'ル', 'M': 'ム', 'N': 'ン', 'O': 'オ',
        'P': 'プ', 'Q': 'キュ', 'R': 'ラ', 'S': 'ス', 'T': 'ト',
        'U': '牛', 'V': 'ヴ', 'W': 'ワ', 'X': 'クス', 'Y': 'ヤ', 'Z': 'ズ'
    };

    function loopFont(span) {
        span.classList.remove(...fontClasses);
        span.classList.add(fontClasses[Math.floor(Math.random() * fontClasses.length)]);
        const katakana = katakanaMap[span.dataset.original.toUpperCase()];
        span.textContent = katakana && Math.random() < 0.05 ? katakana : span.dataset.original;
        span._fontTimeout = setTimeout(() => loopFont(span), 300 + Math.random() * 400);
    }

    function loopColor(span) {
        span.style.color = colors[Math.floor(Math.random() * colors.length)];
        span._colorTimeout = setTimeout(() => loopColor(span), 800 + Math.random() * 700);
    }

    function start(span, withColor) {
        if (!span.dataset.original) span.dataset.original = span.textContent;
        if (!span.dataset.original.trim()) return;
        clearTimeout(span._fontTimeout);
        loopFont(span);
        if (withColor) loopColor(span);
    }

    function stop(span) {
        clearTimeout(span._fontTimeout);
        if (span.dataset.original) span.textContent = span.dataset.original;
        span.classList.remove(...fontClasses);
    }

    let popup = null; // { overlay, cleanup, opener }
    let latestRequest = 0;
    const listTitle = document.title;

    function removePopup() {
        latestRequest++; // Drop a work that is still loading
        if (!popup) return;
        const { overlay, cleanup, opener } = popup;
        popup = null;
        overlay.querySelectorAll('audio').forEach(audio => audio.pause());
        cleanup();
        overlay.remove();
        document.body.style.overflow = '';
        document.title = listTitle;
        opener.focus({ preventScroll: true });
    }

    // Shows a work's own page as a pop-up, so there is one version of it.
    async function showPopup(button) {
        removePopup();
        const request = latestRequest;
        const response = await fetch(button.href);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const work = page.getElementById('work');
        if (!work) throw new Error('No work found at ' + button.href);
        if (request !== latestRequest) return;

        const overlay = document.createElement('div');
        overlay.className = 'work-overlay';
        overlay.tabIndex = -1; // Keeps Escape working after a click inside
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', button.dataset.title);
        overlay.append(...work.children);

        const closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'card-close';
        closeButton.setAttribute('aria-label', 'Close');
        closeButton.textContent = '\u00d7';
        overlay.querySelector('.work-card').prepend(closeButton);

        // Going back returns to the list's address, and popstate closes it.
        closeButton.addEventListener('click', () => history.back());
        overlay.addEventListener('click', event => {
            if (event.target === overlay) history.back();
        });
        overlay.addEventListener('keydown', event => {
            if (event.key === 'Escape') history.back();
        });

        document.body.appendChild(overlay);
        document.body.style.overflow = 'hidden';
        document.title = page.title;
        popup = { overlay, cleanup: window.initWorkCard(overlay), opener: button };
        closeButton.focus();
    }

    function openWork(button) {
        if (history.state && history.state.work === button.dataset.title) return; // Double click
        history.pushState({ work: button.dataset.title }, '', button.href);
        showPopup(button).catch(err => {
            console.error('Error opening work:', err);
            window.location.replace(button.href);
        });
    }

    function init() {
        if (window.musicWorksInitialized) return;
        window.musicWorksInitialized = true;

        document.querySelectorAll('.text-block1 .span-class').forEach(span => start(span, true));

        // Captured on the document so that buttons in pop-ups glitch too.
        const onHover = (type, action) => document.addEventListener(type, event => {
            if (event.target instanceof Element && event.target.matches('.repo-button')) {
                event.target.querySelectorAll('.button-char').forEach(action);
            }
        }, true);
        onHover('mouseenter', span => start(span, false));
        onHover('mouseleave', stop);

        const works = Array.from(document.querySelectorAll('.repo-button[data-title]'));

        works.forEach(button => button.addEventListener('click', event => {
            // Leave "open in a new tab" clicks to the browser.
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openWork(button);
        }));

        if (works.length) {
            window.addEventListener('popstate', event => {
                const title = event.state && event.state.work;
                const button = title && works.find(item => item.dataset.title === title);
                if (button) {
                    showPopup(button).catch(() => window.location.reload());
                } else {
                    removePopup();
                }
            });
        }

        // Older links name a work as #name on its list.
        if (window.location.hash && works.length) {
            let name = '';
            try {
                name = decodeURIComponent(window.location.hash.substring(1));
            } catch (err) { /* not one of ours */ }
            const button = works.find(item => item.dataset.title === name);
            if (button) {
                history.replaceState(null, '', window.location.pathname);
                openWork(button);
            }
        }

        const filter = document.getElementById('tag-filter');
        if (filter) {
            const applyFilter = () => works.forEach(button => {
                const shown = filter.value === 'all' || button.dataset.tags.split('|').includes(filter.value);
                button.style.display = shown ? '' : 'none';
            });
            filter.addEventListener('change', applyFilter);
            // The browser keeps the choice when someone comes back to the list.
            window.addEventListener('pageshow', applyFilter);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
