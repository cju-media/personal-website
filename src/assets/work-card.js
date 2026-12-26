// The score viewer and the parts pop-up of a work's card, whether the card is
// on the work's own page or in a pop-up on a list (see music-works.js).
(function() {
    const PDFJS = '/assets/vendor/pdf.min.js';
    const PDFJS_WORKER = '/assets/vendor/pdf.worker.min.js';
    const JSZIP = '/assets/vendor/jszip.min.js';

    // Standard orchestral score order (top of the score to the bottom).
    // More specific terms are matched before generic ones (longest-first).
    const ORCHESTRAL_ORDER = [
        'piccolo', 'alto flute', 'flute',
        'oboe d\'amore', 'oboe', 'english horn', 'cor anglais',
        'e-flat clarinet', 'bass clarinet', 'contrabass clarinet', 'clarinet',
        'contrabassoon', 'double bassoon', 'bassoon',
        'soprano saxophone', 'alto saxophone', 'tenor saxophone', 'baritone saxophone', 'saxophone',
        'horn in f', 'french horn', 'horn',
        'piccolo trumpet', 'trumpet', 'cornet', 'flugelhorn',
        'bass trombone', 'alto trombone', 'trombone',
        'euphonium', 'baritone horn',
        'tuba', 'contrabass tuba',
        'timpani',
        'snare drum', 'bass drum', 'cymbals', 'tam-tam', 'triangle', 'tambourine', 'woodblock', 'percussion',
        'glockenspiel', 'xylophone', 'vibraphone', 'marimba', 'tubular bells', 'crotales', 'mallets',
        'melodica',
        'harp',
        'piano', 'celesta', 'celeste', 'harpsichord', 'organ',
        'synthesizer', 'synth', 'keyboard', 'laptop', 'electronics', 'tape',
        'electric guitar', 'bass guitar', 'guitar',
        'soprano', 'mezzo-soprano', 'mezzo soprano', 'countertenor', 'contralto', 'alto',
        'tenor', 'bass-baritone', 'baritone', 'bass', 'voice', 'vocal',
        'choir', 'chorus', 'satb',
        'violin ii', 'violin 2', 'violin i', 'violin 1', 'violin',
        'viola', 'violoncello', 'cello',
        'double bass', 'contrabass', 'string bass'
    ];
    const ORCHESTRAL_ORDER_BY_LENGTH = ORCHESTRAL_ORDER.slice().sort((a, b) => b.length - a.length);

    function orchestralRank(label) {
        // For combined parts ("Flute and Mezzo-Soprano") rank by the first-listed instrument
        const s = label.toLowerCase().split(/\s+(?:and|&|\+|\/|,)\s+/)[0].trim();
        const key = ORCHESTRAL_ORDER_BY_LENGTH.find(term => s.includes(term));
        return key ? ORCHESTRAL_ORDER.indexOf(key) : 999; // Unknown instruments go last
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = () => {
                script.remove();
                reject(new Error('Failed to load ' + src));
            };
            document.head.appendChild(script);
        });
    }

    async function showScore(viewer, onClose) {
        if (!window['pdfjs-dist/build/pdf']) await loadScript(PDFJS);
        const pdfjsLib = window['pdfjs-dist/build/pdf'];
        pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
        const loading = pdfjsLib.getDocument({ url: viewer.dataset.pdf, isEvalSupported: false });
        onClose(() => loading.destroy());
        const pdf = await loading.promise;

        // Page 1 sets the size of the placeholders, so pages fit the width.
        const firstPage = await pdf.getPage(1);
        const width = viewer.clientWidth - 20;
        const { width: pdfWidth, height: pdfHeight } = firstPage.getViewport({ scale: 1 });
        const height = Math.floor(width * pdfHeight / pdfWidth);

        async function draw(holder) {
            const page = await pdf.getPage(Number(holder.dataset.page));
            if (!holder.dataset.near || holder.firstChild) return;
            const canvas = document.createElement('canvas');
            const scale = width / page.getViewport({ scale: 1 }).width * (window.devicePixelRatio || 1);
            const viewport = page.getViewport({ scale });
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            holder.style.height = Math.floor(width * viewport.height / viewport.width) + 'px';
            holder.appendChild(canvas);
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        }

        // Draw only the pages near the visible one, and free the rest.
        const observer = new IntersectionObserver(entries => {
            entries.forEach(({ target, isIntersecting }) => {
                target.dataset.near = isIntersecting ? 'true' : '';
                if (isIntersecting) {
                    draw(target).catch(err => {
                        // Closing the pop-up cancels pages that are still drawing.
                        if (target.isConnected) console.error('Error drawing page:', err);
                    });
                } else {
                    target.replaceChildren();
                }
            });
        }, { root: viewer, rootMargin: `${height * 3}px 0px` });

        onClose(() => observer.disconnect());

        viewer.replaceChildren();
        for (let i = 1; i <= pdf.numPages; i++) {
            const holder = document.createElement('div');
            holder.className = 'score-page';
            holder.dataset.page = i;
            holder.style.width = width + 'px';
            holder.style.height = height + 'px';
            viewer.appendChild(holder);
            observer.observe(holder);
        }
    }

    function initScore(viewer, onClose) {
        // The viewer is well below the fold on most works, so wait for it.
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            showScore(viewer, onClose).catch(err => {
                if (!viewer.isConnected) return;
                console.error('Error loading score:', err);
                viewer.innerHTML = '<div class="score-message">The score could not be shown here. Use the button below to open it.</div>';
            });
        }, { rootMargin: '600px' });
        observer.observe(viewer);
        onClose(() => observer.disconnect());
    }

    function initParts(overlay, openButton) {
        const list = overlay.querySelector('.parts-list');
        const parts = Array.from(list.children);
        const sortButtons = overlay.querySelectorAll('[data-sort]');
        const downloadButton = overlay.querySelector('.download-all');

        function sortParts(order) {
            parts.sort((a, b) => {
                const byScore = order === 'score'
                    ? orchestralRank(a.dataset.label) - orchestralRank(b.dataset.label)
                    : 0;
                return byScore || a.dataset.label.localeCompare(b.dataset.label, undefined, { numeric: true });
            });
            list.append(...parts);
            sortButtons.forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.sort === order));
            });
        }

        // Download every part as a single zip containing one folder
        async function downloadAll() {
            const folderName = (overlay.dataset.title + ' - Parts').replace(/[\\/:*?"<>|]/g, '-');
            downloadButton.disabled = true;
            downloadButton.textContent = 'Preparing...';
            try {
                if (!window.JSZip) await loadScript(JSZIP);
                const zip = new window.JSZip();
                const folder = zip.folder(folderName);
                await Promise.all(parts.map(async part => {
                    const response = await fetch(part.href);
                    if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + part.href);
                    folder.file(part.dataset.filename, await response.blob());
                }));
                const link = document.createElement('a');
                link.href = URL.createObjectURL(await zip.generateAsync({ type: 'blob', compression: 'STORE' }));
                link.download = folderName + '.zip';
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                downloadButton.textContent = 'Download all';
            } catch (err) {
                console.error('Download all failed:', err);
                downloadButton.textContent = 'Download failed - retry';
            }
            downloadButton.disabled = false;
        }

        sortButtons.forEach(button => button.addEventListener('click', () => sortParts(button.dataset.sort)));
        downloadButton.addEventListener('click', downloadAll);
        sortParts('score');

        const close = () => {
            overlay.hidden = true;
            openButton.focus();
        };
        openButton.addEventListener('click', () => {
            overlay.hidden = false;
            overlay.querySelector('.card-close').focus();
        });
        overlay.querySelector('.card-close').addEventListener('click', close);
        overlay.addEventListener('click', event => {
            if (event.target === overlay) close();
        });
        overlay.addEventListener('keydown', event => {
            // Close only the parts, not a work's pop-up underneath.
            if (event.key === 'Escape') {
                event.stopPropagation();
                close();
            }
        });
    }

    // Sets up the card inside root. Returns a function that frees its score.
    window.initWorkCard = function(root) {
        const cleanups = [];
        let closed = false;
        const onClose = cleanup => closed ? cleanup() : cleanups.push(cleanup);

        const viewer = root.querySelector('.score-viewer');
        if (viewer) initScore(viewer, onClose);
        const parts = root.querySelector('.parts-overlay');
        if (parts) initParts(parts, root.querySelector('.open-parts'));

        return () => {
            closed = true;
            cleanups.forEach(cleanup => cleanup());
        };
    };

    function init() {
        const work = document.getElementById('work');
        if (!work || window.workCardInitialized) return;
        window.workCardInitialized = true;
        window.initWorkCard(work);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
