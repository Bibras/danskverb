// ===================================================================
// DanskVerb — Application Logic
// Interactive vocabulary builder for 500 Danish verbs
// ===================================================================

// ─── Danish Pronunciation (Multiple TTS sources) ───
let currentAudio = null;
let ttsSource = 'google'; // 'google' or 'browser'

function initSpeech() {
    // Pre-load browser voices for fallback
    if ('speechSynthesis' in window) {
        speechSynthesis.getVoices();
        speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
    }
}

function speakDanish(text) {
    // Stop any currently playing audio
    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        currentAudio = null;
    }
    if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
    }

    // Split on periods for sequential playback of conjugation forms
    const parts = text.split('.').map(s => s.trim()).filter(s => s.length > 0);
    playPartsSequentially(parts, 0);
}

function playPartsSequentially(parts, index) {
    if (index >= parts.length) {
        currentAudio = null;
        return;
    }

    const text = parts[index];
    const encoded = encodeURIComponent(text);

    // Use googleapis.com with client=gtx — this reliably returns
    // the correct language audio based on the tl parameter
    const url = `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=da&q=${encoded}`;

    const audio = new Audio();
    currentAudio = audio;

    audio.onended = () => {
        setTimeout(() => playPartsSequentially(parts, index + 1), 400);
    };

    audio.onerror = () => {
        // If Google TTS fails, fall back to browser speech synthesis
        browserSpeak(parts, index);
    };

    audio.src = url;
    audio.play().catch(() => {
        browserSpeak(parts, index);
    });
}

function browserSpeak(parts, fromIndex) {
    if (!('speechSynthesis' in window)) {
        showToast('⚠️ Audio not available');
        return;
    }

    const remaining = parts.slice(fromIndex);

    function speakPart(i) {
        if (i >= remaining.length) return;
        const utterance = new SpeechSynthesisUtterance(remaining[i]);
        utterance.lang = 'da-DK';
        utterance.rate = 0.8;
        // Try to find a Danish voice
        const voices = speechSynthesis.getVoices();
        const daVoice = voices.find(v => v.lang === 'da-DK')
            || voices.find(v => v.lang.startsWith('da'));
        if (daVoice) utterance.voice = daVoice;
        utterance.onend = () => {
            setTimeout(() => speakPart(i + 1), 300);
        };
        speechSynthesis.speak(utterance);
    }

    speechSynthesis.cancel();
    speakPart(0);
}



// ─── State Management ─── 
const STATE_KEY = 'danskverb_state';

let state = loadState();

function getDefaultState() {
    return {
        favorites: [],
        verbProgress: {},   // { verbId: { level: 'new'|'learning'|'familiar'|'mastered', correct: 0, wrong: 0 } }
        sessions: [],       // [{ type, score, total, date, time }]
        streak: 0,
        lastActiveDate: null,
        totalCorrect: 0,
        totalWrong: 0,
        activityDays: {}    // { 'YYYY-MM-DD': count }
    };
}

function loadState() {
    try {
        const saved = localStorage.getItem(STATE_KEY);
        if (saved) {
            return { ...getDefaultState(), ...JSON.parse(saved) };
        }
    } catch (e) { console.warn('Could not load state', e); }
    return getDefaultState();
}

function saveState() {
    try {
        localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (e) { console.warn('Could not save state', e); }
}

// ─── Verb Helper Functions ─── 
function getVerb(index) {
    const v = VERB_DATA[index];
    return {
        id: v[0],
        english: v[1],
        danish: v[2],
        type: v[3],
        present: v[4],
        past: v[5],
        perfect: v[6]
    };
}

function getAllVerbs() {
    return VERB_DATA.map((_, i) => getVerb(i));
}

function getVerbsByFilter(filter) {
    const all = getAllVerbs();
    switch (filter) {
        case 'b1': return all.filter(v => v.type === 'b1');
        case 'b2': return all.filter(v => v.type === 'b2');
        case 'uv': return all.filter(v => v.type === 'uv');
        case 'favorites': return all.filter(v => state.favorites.includes(v.id));
        case 'difficult': return all.filter(v => {
            const p = state.verbProgress[v.id];
            return p && p.wrong > p.correct;
        });
        default: return all;
    }
}

function getVerbProgress(id) {
    return state.verbProgress[id] || { level: 'new', correct: 0, wrong: 0 };
}

function updateVerbProgress(id, correct) {
    if (!state.verbProgress[id]) {
        state.verbProgress[id] = { level: 'new', correct: 0, wrong: 0 };
    }
    const p = state.verbProgress[id];
    if (correct) {
        p.correct++;
        state.totalCorrect++;
    } else {
        p.wrong++;
        state.totalWrong++;
    }
    // Update level
    const total = p.correct + p.wrong;
    if (p.correct >= 5 && p.correct / total >= 0.85) p.level = 'mastered';
    else if (p.correct >= 3 && p.correct / total >= 0.6) p.level = 'familiar';
    else if (total >= 1) p.level = 'learning';
    else p.level = 'new';

    // Track activity
    const today = new Date().toISOString().split('T')[0];
    state.activityDays[today] = (state.activityDays[today] || 0) + 1;

    // Update streak
    updateStreak();
    saveState();
}

function updateStreak() {
    const today = new Date().toISOString().split('T')[0];
    if (state.lastActiveDate === today) return;

    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    if (state.lastActiveDate === yesterday) {
        state.streak++;
    } else if (state.lastActiveDate !== today) {
        state.streak = 1;
    }
    state.lastActiveDate = today;
}

// ─── Navigation ─── 
function switchView(viewName) {
    // Update nav
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.toggle('active', item.dataset.view === viewName);
    });

    // Update views
    document.querySelectorAll('.view').forEach(view => {
        view.classList.toggle('active', view.id === `view-${viewName}`);
    });

    // Close mobile sidebar
    closeSidebar();

    // Initialize view
    switch (viewName) {
        case 'dashboard': initDashboard(); break;
        case 'flashcards': initFlashcards(); break;
        case 'quiz': initQuizSetup(); break;
        case 'conjugation': initConjugation(); break;
        case 'wordlist': initWordList(); break;
        case 'progress': initProgress(); break;
    }
}

// Sidebar navigation
document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => switchView(item.dataset.view));
});

// Mobile menu
document.getElementById('menu-toggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('sidebar-overlay').classList.toggle('active');
});

function closeSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-overlay').classList.remove('active');
}

// ─── Toast ─── 
function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
}

// ─── Particles ─── 
function initParticles() {
    const container = document.getElementById('particles-container');
    const colors = ['rgba(99,102,241,0.15)', 'rgba(6,182,212,0.1)', 'rgba(139,92,246,0.12)', 'rgba(236,72,153,0.08)'];

    for (let i = 0; i < 30; i++) {
        const particle = document.createElement('div');
        particle.classList.add('particle');
        const size = Math.random() * 4 + 2;
        particle.style.width = `${size}px`;
        particle.style.height = `${size}px`;
        particle.style.left = `${Math.random() * 100}%`;
        particle.style.background = colors[Math.floor(Math.random() * colors.length)];
        particle.style.animationDuration = `${Math.random() * 20 + 15}s`;
        particle.style.animationDelay = `${Math.random() * 15}s`;
        container.appendChild(particle);
    }
}

// ===================================================================
// DASHBOARD
// ===================================================================
function initDashboard() {
    const allVerbs = getAllVerbs();
    const totalVerbs = allVerbs.length;

    // Calculate stats
    let learned = 0, mastered = 0;
    Object.values(state.verbProgress).forEach(p => {
        if (p.level !== 'new') learned++;
        if (p.level === 'mastered') mastered++;
    });

    const totalAttempts = state.totalCorrect + state.totalWrong;
    const accuracy = totalAttempts > 0 ? Math.round((state.totalCorrect / totalAttempts) * 100) : 0;

    // Update stats
    animateCounter('stat-learned-value', learned);
    animateCounter('stat-mastered-value', mastered);
    document.getElementById('stat-accuracy-value').textContent = accuracy + '%';
    animateCounter('stat-sessions-value', state.sessions.length);

    setTimeout(() => {
        document.getElementById('stat-learned-bar').style.width = `${(learned / totalVerbs) * 100}%`;
        document.getElementById('stat-mastered-bar').style.width = `${(mastered / totalVerbs) * 100}%`;
        document.getElementById('stat-accuracy-bar').style.width = `${accuracy}%`;
        document.getElementById('stat-sessions-bar').style.width = `${Math.min(state.sessions.length / 50, 1) * 100}%`;
    }, 100);

    // Streak
    updateStreakDisplay();

    // Verb of the Day
    initVerbOfDay();

    // Category overview
    initCategoryOverview();
}

function animateCounter(elementId, target) {
    const el = document.getElementById(elementId);
    const duration = 800;
    const start = parseInt(el.textContent) || 0;
    const startTime = performance.now();

    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = Math.round(start + (target - start) * eased);
        if (progress < 1) requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
}

function updateStreakDisplay() {
    document.getElementById('streak-count').textContent = state.streak;
    document.getElementById('mobile-streak-count').textContent = state.streak;
}

function initVerbOfDay() {
    // Pick a verb based on the day
    const dayIndex = Math.floor(Date.now() / 86400000) % VERB_DATA.length;
    const verb = getVerb(dayIndex);

    document.getElementById('vod-danish').textContent = `at ${verb.danish}`;
    document.getElementById('vod-english').textContent = `to ${verb.english}`;
    document.getElementById('vod-present').textContent = verb.present;
    document.getElementById('vod-past').textContent = verb.past;
    document.getElementById('vod-perfect').textContent = `har ${verb.perfect}`;

    // Wire up speak button
    const speakBtn = document.getElementById('vod-speak-btn');
    if (speakBtn) {
        speakBtn.onclick = () => speakDanish(`at ${verb.danish}. ${verb.present}. ${verb.past}. har ${verb.perfect}`);
    }

    // Example sentence
    const example = EXAMPLE_SENTENCES[verb.danish];
    const exampleEl = document.getElementById('vod-example');
    if (example) {
        exampleEl.innerHTML = `<em>"${example.da}"</em><span>— ${example.en}</span>`;
        exampleEl.style.display = '';
    } else {
        exampleEl.style.display = 'none';
    }
}

function initCategoryOverview() {
    const container = document.getElementById('category-overview');
    const allVerbs = getAllVerbs();
    const b1 = allVerbs.filter(v => v.type === 'b1').length;
    const b2 = allVerbs.filter(v => v.type === 'b2').length;
    const uv = allVerbs.filter(v => v.type === 'uv').length;

    container.innerHTML = `
        <div class="category-pill cat-b1">
            <div class="pill-dot"></div>
            <span>Regular (b1)</span>
            <span class="pill-count">${b1}</span>
        </div>
        <div class="category-pill cat-b2">
            <div class="pill-dot"></div>
            <span>Regular (b2)</span>
            <span class="pill-count">${b2}</span>
        </div>
        <div class="category-pill cat-uv">
            <div class="pill-dot"></div>
            <span>Irregular (uv)</span>
            <span class="pill-count">${uv}</span>
        </div>
        <div class="category-pill">
            <div class="pill-dot" style="background: var(--warn-400)"></div>
            <span>⭐ Favorites</span>
            <span class="pill-count">${state.favorites.length}</span>
        </div>
    `;
}

// ===================================================================
// FLASHCARDS
// ===================================================================
let fcVerbs = [];
let fcIndex = 0;
let fcFlipped = false;

function initFlashcards() {
    const filter = document.getElementById('flashcard-category').value;
    fcVerbs = getVerbsByFilter(filter);
    if (fcVerbs.length === 0) {
        fcVerbs = getAllVerbs();
        showToast('No verbs in this filter. Showing all verbs.');
    }
    fcIndex = 0;
    fcFlipped = false;
    renderFlashcard();
}

document.getElementById('flashcard-category').addEventListener('change', initFlashcards);
document.getElementById('flashcard-direction').addEventListener('change', renderFlashcard);

function renderFlashcard() {
    if (fcVerbs.length === 0) return;
    const verb = fcVerbs[fcIndex];
    const direction = document.getElementById('flashcard-direction').value;

    // Reset flip
    fcFlipped = false;
    document.getElementById('flashcard').classList.remove('flipped');

    // Progress
    document.getElementById('fc-current').textContent = fcIndex + 1;
    document.getElementById('fc-total').textContent = fcVerbs.length;
    document.getElementById('fc-progress-fill').style.width = `${((fcIndex + 1) / fcVerbs.length) * 100}%`;

    // Category tag
    const tagClass = verb.type;
    const tagText = verb.type === 'uv' ? 'Irregular' : `Regular (${verb.type})`;
    document.getElementById('fc-category-tag').textContent = tagText;
    document.getElementById('fc-category-tag-back').textContent = tagText;

    if (direction === 'en-da') {
        document.getElementById('fc-front-word').textContent = `to ${verb.english}`;
        document.getElementById('fc-back-word').textContent = `at ${verb.danish}`;
    } else {
        document.getElementById('fc-front-word').textContent = `at ${verb.danish}`;
        document.getElementById('fc-back-word').textContent = `to ${verb.english}`;
    }

    document.getElementById('fc-present').textContent = verb.present;
    document.getElementById('fc-past').textContent = verb.past;
    document.getElementById('fc-perfect').textContent = `har ${verb.perfect}`;

    // Wire up speak buttons
    const fcSpeakFront = document.getElementById('fc-speak-front');
    const fcSpeakBack = document.getElementById('fc-speak-back');
    if (fcSpeakFront) {
        if (direction === 'da-en') {
            fcSpeakFront.style.display = '';
            fcSpeakFront.onclick = (e) => { e.stopPropagation(); speakDanish(`at ${verb.danish}`); };
        } else {
            fcSpeakFront.style.display = 'none';
        }
    }
    if (fcSpeakBack) {
        fcSpeakBack.onclick = (e) => { e.stopPropagation(); speakDanish(`at ${verb.danish}. ${verb.present}. ${verb.past}. har ${verb.perfect}`); };
    }

    // Favorite button
    const favBtn = document.getElementById('fc-btn-fav');
    favBtn.classList.toggle('is-favorite', state.favorites.includes(verb.id));
}

function flipCard() {
    fcFlipped = !fcFlipped;
    document.getElementById('flashcard').classList.toggle('flipped', fcFlipped);
}

function nextCard() {
    if (fcVerbs.length === 0) return;
    fcIndex = (fcIndex + 1) % fcVerbs.length;
    renderFlashcard();
}

function prevCard() {
    if (fcVerbs.length === 0) return;
    fcIndex = (fcIndex - 1 + fcVerbs.length) % fcVerbs.length;
    renderFlashcard();
}

function rateCard(rating) {
    if (fcVerbs.length === 0) return;
    const verb = fcVerbs[fcIndex];

    switch (rating) {
        case 'hard':
            updateVerbProgress(verb.id, false);
            break;
        case 'ok':
            updateVerbProgress(verb.id, true);
            break;
        case 'easy':
            updateVerbProgress(verb.id, true);
            updateVerbProgress(verb.id, true); // Double credit
            break;
    }

    const emojis = { hard: '💪 Keep practicing!', ok: '👍 Getting there!', easy: '🌟 Excellent!' };
    showToast(emojis[rating]);
    nextCard();
}

function toggleFavorite() {
    if (fcVerbs.length === 0) return;
    const verb = fcVerbs[fcIndex];
    const idx = state.favorites.indexOf(verb.id);
    if (idx === -1) {
        state.favorites.push(verb.id);
        showToast('⭐ Added to favorites!');
    } else {
        state.favorites.splice(idx, 1);
        showToast('Removed from favorites');
    }
    saveState();
    document.getElementById('fc-btn-fav').classList.toggle('is-favorite', state.favorites.includes(verb.id));
}

function shuffleCards() {
    for (let i = fcVerbs.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fcVerbs[i], fcVerbs[j]] = [fcVerbs[j], fcVerbs[i]];
    }
    fcIndex = 0;
    renderFlashcard();
    showToast('🔀 Cards shuffled!');
}

// Keyboard shortcuts for flashcards
document.addEventListener('keydown', (e) => {
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;

    if (activeView.id === 'view-flashcards') {
        switch (e.key) {
            case ' ':
            case 'Enter':
                e.preventDefault();
                flipCard();
                break;
            case 'ArrowLeft':
                prevCard();
                break;
            case 'ArrowRight':
                nextCard();
                break;
            case '1':
                rateCard('hard');
                break;
            case '2':
                rateCard('ok');
                break;
            case '3':
                rateCard('easy');
                break;
        }
    }

    if (activeView.id === 'view-conjugation') {
        if (e.key === 'Enter') {
            e.preventDefault();
            checkConjugation();
        }
    }
});

// ===================================================================
// QUIZ
// ===================================================================
let quizVerbs = [];
let quizIndex = 0;
let quizCorrect = 0;
let quizAmount = 10;
let quizMistakes = [];
let quizStartTime = 0;
let quizTimerInterval = null;

function initQuizSetup() {
    document.getElementById('quiz-setup').style.display = '';
    document.getElementById('quiz-active').style.display = 'none';
    document.getElementById('quiz-results').style.display = 'none';

    // Quiz amount buttons
    document.querySelectorAll('.quiz-amount-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.quiz-amount-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            quizAmount = parseInt(btn.dataset.amount);
        });
    });
}

function startQuiz() {
    const filter = document.getElementById('quiz-category').value;
    let pool = getVerbsByFilter(filter);

    if (pool.length < 4) {
        showToast('Need at least 4 verbs for a quiz!');
        return;
    }

    // Shuffle and take quiz amount
    pool = shuffleArray([...pool]);
    quizVerbs = pool.slice(0, Math.min(quizAmount, pool.length));
    quizIndex = 0;
    quizCorrect = 0;
    quizMistakes = [];

    document.getElementById('quiz-setup').style.display = 'none';
    document.getElementById('quiz-active').style.display = '';
    document.getElementById('quiz-results').style.display = 'none';

    document.getElementById('quiz-total-q').textContent = quizVerbs.length;

    // Start timer
    quizStartTime = Date.now();
    if (quizTimerInterval) clearInterval(quizTimerInterval);
    quizTimerInterval = setInterval(updateQuizTimer, 1000);

    renderQuizQuestion();
}

function updateQuizTimer() {
    const elapsed = Math.floor((Date.now() - quizStartTime) / 1000);
    const mins = Math.floor(elapsed / 60);
    const secs = elapsed % 60;
    document.getElementById('quiz-timer').textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
}

function renderQuizQuestion() {
    if (quizIndex >= quizVerbs.length) {
        finishQuiz();
        return;
    }

    const verb = quizVerbs[quizIndex];
    const quizType = document.getElementById('quiz-type').value;
    const allVerbs = getAllVerbs();

    document.getElementById('quiz-q-number').textContent = `Question ${quizIndex + 1}`;
    document.getElementById('quiz-correct').textContent = quizCorrect;
    document.getElementById('quiz-progress-fill').style.width = `${((quizIndex) / quizVerbs.length) * 100}%`;
    document.getElementById('quiz-feedback').style.display = 'none';

    let prompt, correctAnswer, options;

    if (quizType === 'conjugation') {
        const forms = ['present', 'past', 'perfect'];
        const form = forms[Math.floor(Math.random() * forms.length)];
        prompt = `What is the <strong>${form} tense</strong> of "<em>at ${verb.danish}</em>" (${verb.english})?`;
        correctAnswer = form === 'perfect' ? `har ${verb[form]}` : verb[form];

        // Generate wrong options from other verbs
        let wrongOptions = shuffleArray(allVerbs.filter(v => v.id !== verb.id))
            .slice(0, 3)
            .map(v => form === 'perfect' ? `har ${v[form]}` : v[form]);
        options = shuffleArray([correctAnswer, ...wrongOptions]);
    } else if (quizType === 'da-en') {
        prompt = `What does "<em>at ${verb.danish}</em>" mean in English?`;
        correctAnswer = `to ${verb.english}`;
        let wrongOptions = shuffleArray(allVerbs.filter(v => v.id !== verb.id))
            .slice(0, 3)
            .map(v => `to ${v.english}`);
        options = shuffleArray([correctAnswer, ...wrongOptions]);
    } else {
        prompt = `What is the Danish translation of "<em>to ${verb.english}</em>"?`;
        correctAnswer = `at ${verb.danish}`;
        let wrongOptions = shuffleArray(allVerbs.filter(v => v.id !== verb.id))
            .slice(0, 3)
            .map(v => `at ${v.danish}`);
        options = shuffleArray([correctAnswer, ...wrongOptions]);
    }

    document.getElementById('quiz-prompt').innerHTML = prompt;

    const optionsContainer = document.getElementById('quiz-options');
    optionsContainer.innerHTML = options.map(opt => `
        <button class="quiz-option" onclick="selectAnswer(this, '${escapeHtml(opt)}', '${escapeHtml(correctAnswer)}')">${opt}</button>
    `).join('');
}

function selectAnswer(btn, selected, correct) {
    const allBtns = document.querySelectorAll('.quiz-option');
    allBtns.forEach(b => {
        b.classList.add('disabled');
        b.onclick = null;
    });

    const verb = quizVerbs[quizIndex];
    const isCorrect = selected === correct;

    if (isCorrect) {
        btn.classList.add('correct');
        quizCorrect++;
        updateVerbProgress(verb.id, true);
    } else {
        btn.classList.add('wrong');
        // Highlight the correct one
        allBtns.forEach(b => {
            if (b.textContent === correct) b.classList.add('correct');
        });
        updateVerbProgress(verb.id, false);
        quizMistakes.push({
            question: verb.english,
            correctAnswer: correct,
            yourAnswer: selected
        });
    }

    // Show feedback
    const feedback = document.getElementById('quiz-feedback');
    const feedbackText = document.getElementById('quiz-feedback-text');
    feedback.style.display = '';

    if (isCorrect) {
        feedbackText.innerHTML = `✅ Correct! <strong>at ${verb.danish}</strong> — ${verb.present} / ${verb.past} / har ${verb.perfect}`;
    } else {
        feedbackText.innerHTML = `❌ Incorrect. The correct answer is: <strong>${correct}</strong>`;
    }

    document.getElementById('quiz-correct').textContent = quizCorrect;
}

function nextQuestion() {
    quizIndex++;
    renderQuizQuestion();
}

function finishQuiz() {
    if (quizTimerInterval) clearInterval(quizTimerInterval);

    document.getElementById('quiz-active').style.display = 'none';
    document.getElementById('quiz-results').style.display = '';

    const total = quizVerbs.length;
    const pct = Math.round((quizCorrect / total) * 100);
    const elapsed = Math.floor((Date.now() - quizStartTime) / 1000);
    const mins = Math.floor(elapsed / 60);
    const secs = elapsed % 60;

    // Emoji & title
    let emoji, title;
    if (pct >= 90) { emoji = '🏆'; title = 'Outstanding!'; }
    else if (pct >= 70) { emoji = '🎉'; title = 'Great Job!'; }
    else if (pct >= 50) { emoji = '👍'; title = 'Good Effort!'; }
    else { emoji = '💪'; title = 'Keep Practicing!'; }

    document.getElementById('quiz-results-emoji').textContent = emoji;
    document.getElementById('quiz-results-title').textContent = title;
    document.getElementById('quiz-results-big').textContent = `${quizCorrect}/${total}`;
    document.getElementById('quiz-results-pct').textContent = `${pct}% Accuracy`;
    document.getElementById('quiz-results-time').textContent = `Completed in ${mins}:${secs.toString().padStart(2, '0')}`;

    // Save session
    state.sessions.push({
        type: 'Quiz',
        score: quizCorrect,
        total: total,
        date: new Date().toISOString(),
        time: elapsed
    });
    saveState();

    // Hide mistakes list initially
    document.getElementById('quiz-mistakes-list').style.display = 'none';
}

function retryQuiz() {
    startQuiz();
}

function reviewMistakes() {
    const list = document.getElementById('quiz-mistakes-list');
    if (list.style.display !== 'none') {
        list.style.display = 'none';
        return;
    }

    if (quizMistakes.length === 0) {
        list.innerHTML = '<div class="mistake-item"><span class="mistake-question">No mistakes! Perfect score! 🎉</span></div>';
    } else {
        list.innerHTML = quizMistakes.map(m => `
            <div class="mistake-item">
                <span class="mistake-question">to ${m.question}</span>
                <span class="mistake-answer">${m.correctAnswer}</span>
            </div>
        `).join('');
    }
    list.style.display = '';
}

// ===================================================================
// CONJUGATION DRILL
// ===================================================================
let conjVerbs = [];
let conjIndex = 0;
let conjForm = 'present';
let conjCorrectCount = 0;
let conjWrongCount = 0;

function initConjugation() {
    conjVerbs = shuffleArray([...getAllVerbs()]);
    conjIndex = 0;
    conjCorrectCount = 0;
    conjWrongCount = 0;
    pickConjForm();
    renderConjugation();
}

function pickConjForm() {
    const forms = ['present', 'past', 'perfect'];
    conjForm = forms[Math.floor(Math.random() * forms.length)];
}

function renderConjugation() {
    if (conjVerbs.length === 0) return;
    const verb = conjVerbs[conjIndex];

    document.getElementById('conj-english').textContent = `to ${verb.english}`;
    document.getElementById('conj-infinitive').textContent = `at ${verb.danish}`;
    document.getElementById('conj-type-badge').textContent = verb.type === 'uv' ? 'Irregular' : `Regular (${verb.type})`;
    document.getElementById('conj-form-label').innerHTML = `Write the <strong>${conjForm} tense</strong> form:`;
    document.getElementById('conj-input').value = '';
    document.getElementById('conj-input').classList.remove('correct', 'wrong');
    document.getElementById('conj-feedback').style.display = 'none';

    // Wire up speak button
    const conjSpeak = document.getElementById('conj-speak-btn');
    if (conjSpeak) {
        conjSpeak.onclick = () => speakDanish(`at ${verb.danish}`);
    }
    document.getElementById('conj-correct').textContent = conjCorrectCount;
    document.getElementById('conj-wrong').textContent = conjWrongCount;

    document.getElementById('conj-input').focus();
}

function checkConjugation() {
    const verb = conjVerbs[conjIndex];
    const input = document.getElementById('conj-input').value.trim().toLowerCase();
    let correct;

    if (conjForm === 'perfect') {
        correct = `har ${verb.perfect}`;
    } else {
        correct = verb[conjForm];
    }

    const feedback = document.getElementById('conj-feedback');
    const inputEl = document.getElementById('conj-input');

    if (input === correct.toLowerCase()) {
        inputEl.classList.add('correct');
        feedback.className = 'conj-feedback correct';
        feedback.textContent = '✅ Correct! Well done!';
        feedback.style.display = '';
        conjCorrectCount++;
        updateVerbProgress(verb.id, true);
    } else {
        inputEl.classList.add('wrong');
        feedback.className = 'conj-feedback wrong';
        feedback.innerHTML = `❌ The correct answer is: <strong>${correct}</strong>`;
        feedback.style.display = '';
        conjWrongCount++;
        updateVerbProgress(verb.id, false);
    }

    document.getElementById('conj-correct').textContent = conjCorrectCount;
    document.getElementById('conj-wrong').textContent = conjWrongCount;

    // Auto-advance after delay
    setTimeout(() => {
        conjIndex = (conjIndex + 1) % conjVerbs.length;
        pickConjForm();
        renderConjugation();
    }, 1800);
}

function skipConjugation() {
    conjIndex = (conjIndex + 1) % conjVerbs.length;
    pickConjForm();
    renderConjugation();
}

// ===================================================================
// WORD LIST
// ===================================================================
let wlPage = 0;
const WL_PAGE_SIZE = 50;
let wlFilter = 'all';
let wlSearch = '';
let wlSortBy = 'number';
let wlSortAsc = true;

function initWordList() {
    wlPage = 0;
    renderWordList();
}

document.getElementById('wordlist-search').addEventListener('input', (e) => {
    wlSearch = e.target.value.toLowerCase();
    wlPage = 0;
    renderWordList();
});

document.querySelectorAll('.filter-chip').forEach(chip => {
    chip.addEventListener('click', () => {
        document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        wlFilter = chip.dataset.filter;
        wlPage = 0;
        renderWordList();
    });
});

document.querySelectorAll('.wordlist-table th.sortable').forEach(th => {
    th.addEventListener('click', () => {
        const sort = th.dataset.sort;
        if (wlSortBy === sort) {
            wlSortAsc = !wlSortAsc;
        } else {
            wlSortBy = sort;
            wlSortAsc = true;
        }
        renderWordList();
    });
});

function renderWordList() {
    let verbs = getVerbsByFilter(wlFilter);

    // Search
    if (wlSearch) {
        verbs = verbs.filter(v =>
            v.english.toLowerCase().includes(wlSearch) ||
            v.danish.toLowerCase().includes(wlSearch) ||
            v.present.toLowerCase().includes(wlSearch) ||
            v.past.toLowerCase().includes(wlSearch) ||
            v.perfect.toLowerCase().includes(wlSearch)
        );
    }

    // Sort
    verbs.sort((a, b) => {
        let valA, valB;
        switch (wlSortBy) {
            case 'number': valA = a.id; valB = b.id; break;
            case 'english': valA = a.english; valB = b.english; break;
            case 'danish': valA = a.danish; valB = b.danish; break;
            case 'type': valA = a.type; valB = b.type; break;
            default: valA = a.id; valB = b.id;
        }
        if (typeof valA === 'string') {
            return wlSortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        return wlSortAsc ? valA - valB : valB - valA;
    });

    // Paginate
    const totalPages = Math.ceil(verbs.length / WL_PAGE_SIZE);
    const pageVerbs = verbs.slice(wlPage * WL_PAGE_SIZE, (wlPage + 1) * WL_PAGE_SIZE);

    const tbody = document.getElementById('wordlist-tbody');
    tbody.innerHTML = pageVerbs.map(v => `
        <tr>
            <td>${v.id}</td>
            <td>to ${v.english}</td>
            <td>
                <span class="danish-cell">
                    <button class="speak-btn-mini" onclick="speakDanish('at ${v.danish.replace(/'/g, "\\'")}'" title="Listen" aria-label="Pronounce">🔊</button>
                    at ${v.danish}
                </span>
            </td>
            <td>${v.present}</td>
            <td>${v.past}</td>
            <td>har ${v.perfect}</td>
            <td><span class="type-badge ${v.type}">${v.type === 'uv' ? 'IRR' : v.type.toUpperCase()}</span></td>
            <td><button class="fav-btn ${state.favorites.includes(v.id) ? 'is-fav' : ''}" onclick="toggleWordFav(${v.id}, this)" aria-label="Toggle favorite">⭐</button></td>
        </tr>
    `).join('');

    // Pagination
    const paginationEl = document.getElementById('wordlist-pagination');
    if (totalPages <= 1) {
        paginationEl.innerHTML = '';
    } else {
        paginationEl.innerHTML = Array.from({ length: totalPages }, (_, i) =>
            `<button class="page-btn ${i === wlPage ? 'active' : ''}" onclick="goToPage(${i})">${i + 1}</button>`
        ).join('');
    }
}

function goToPage(page) {
    wlPage = page;
    renderWordList();
    document.querySelector('.wordlist-table-wrapper').scrollTop = 0;
}

function toggleWordFav(id, btn) {
    const idx = state.favorites.indexOf(id);
    if (idx === -1) {
        state.favorites.push(id);
        btn.classList.add('is-fav');
    } else {
        state.favorites.splice(idx, 1);
        btn.classList.remove('is-fav');
    }
    saveState();
}

// ===================================================================
// PROGRESS VIEW
// ===================================================================
function initProgress() {
    const allVerbs = getAllVerbs();
    const total = allVerbs.length;

    // Mastery counts
    let counts = { new: 0, learning: 0, familiar: 0, mastered: 0 };
    allVerbs.forEach(v => {
        const p = getVerbProgress(v.id);
        counts[p.level]++;
    });

    const learnedPct = ((total - counts.new) / total) * 100;

    // Progress ring
    document.getElementById('progress-ring-pct').textContent = Math.round(learnedPct) + '%';
    const circumference = 2 * Math.PI * 85; // ~534
    setTimeout(() => {
        document.getElementById('progress-ring-fill').style.strokeDashoffset = circumference - (learnedPct / 100) * circumference;
    }, 100);

    // Add SVG gradient definition
    const ringSvg = document.querySelector('.progress-ring');
    if (!ringSvg.querySelector('defs')) {
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.innerHTML = `
            <linearGradient id="progressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:#6366f1"/>
                <stop offset="100%" style="stop-color:#8b5cf6"/>
            </linearGradient>
        `;
        ringSvg.prepend(defs);
    }
    document.getElementById('progress-ring-fill').style.stroke = 'url(#progressGradient)';

    // Mastery bars
    document.getElementById('mastery-new-count').textContent = counts.new;
    document.getElementById('mastery-learning-count').textContent = counts.learning;
    document.getElementById('mastery-familiar-count').textContent = counts.familiar;
    document.getElementById('mastery-mastered-count').textContent = counts.mastered;

    setTimeout(() => {
        document.getElementById('mastery-new-bar').style.width = `${(counts.new / total) * 100}%`;
        document.getElementById('mastery-learning-bar').style.width = `${(counts.learning / total) * 100}%`;
        document.getElementById('mastery-familiar-bar').style.width = `${(counts.familiar / total) * 100}%`;
        document.getElementById('mastery-mastered-bar').style.width = `${(counts.mastered / total) * 100}%`;
    }, 200);

    // Session history
    renderSessionHistory();

    // Activity heatmap
    renderHeatmap();
}

function renderSessionHistory() {
    const list = document.getElementById('history-list');
    if (state.sessions.length === 0) {
        list.innerHTML = '<div class="history-empty">No sessions yet. Start learning! 🚀</div>';
        return;
    }

    const recent = [...state.sessions].reverse().slice(0, 15);
    list.innerHTML = recent.map(s => {
        const date = new Date(s.date);
        const dateStr = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
        const pct = Math.round((s.score / s.total) * 100);
        return `
            <div class="history-item">
                <span class="history-type">${s.type}</span>
                <span class="history-score">${s.score}/${s.total} (${pct}%)</span>
                <span class="history-date">${dateStr}</span>
            </div>
        `;
    }).join('');
}

function renderHeatmap() {
    const container = document.getElementById('heatmap-container');
    container.innerHTML = '';

    const today = new Date();
    const days = 90; // Show last 90 days

    for (let i = days - 1; i >= 0; i--) {
        const date = new Date(today);
        date.setDate(date.getDate() - i);
        const dateStr = date.toISOString().split('T')[0];
        const count = state.activityDays[dateStr] || 0;

        let level;
        if (count === 0) level = 0;
        else if (count <= 5) level = 1;
        else if (count <= 15) level = 2;
        else if (count <= 30) level = 3;
        else level = 4;

        const day = document.createElement('div');
        day.className = `heatmap-day heatmap-${level}`;
        day.title = `${dateStr}: ${count} activities`;
        container.appendChild(day);
    }
}

function resetProgress() {
    if (confirm('Are you sure you want to reset all progress? This cannot be undone.')) {
        state = getDefaultState();
        saveState();
        initProgress();
        showToast('All progress has been reset.');
    }
}

// ===================================================================
// UTILITIES
// ===================================================================
function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function escapeHtml(str) {
    return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

// ===================================================================
// INITIALIZATION
// ===================================================================
document.addEventListener('DOMContentLoaded', () => {
    initSpeech();
    initParticles();
    updateStreak();
    saveState();
    initDashboard();
});
