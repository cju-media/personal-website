// Shared by the Originals, Arrangements and Media Scores lists and by each
// work's page: the glitching titles and buttons, and the tag filter.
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

    function init() {
        if (window.musicWorksInitialized) return;
        window.musicWorksInitialized = true;

        document.querySelectorAll('.text-block1 .span-class').forEach(span => start(span, true));

        document.querySelectorAll('.repo-button').forEach(button => {
            const chars = button.querySelectorAll('.button-char');
            button.addEventListener('mouseenter', () => chars.forEach(span => start(span, false)));
            button.addEventListener('mouseleave', () => chars.forEach(stop));
        });

        const works = Array.from(document.querySelectorAll('.repo-button[data-title]'));

        // Works used to open in a pop-up at #name, so send those links on.
        if (window.location.hash && works.length) {
            let name = '';
            try {
                name = decodeURIComponent(window.location.hash.substring(1));
            } catch (err) { /* not one of ours */ }
            const match = works.find(button => button.dataset.title === name);
            if (match) window.location.replace(match.href);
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
