/**
 * Namaste Pronounce - Core Application Logic
 * Integrates Web Speech API, IndexedDB, MediaRecorder, and UI interactions.
 */

// Global State
let INDIAN_NAMES_DATABASE = [];
let activeName = null;
let db = null;
let mediaRecorder = null;
let recordedChunks = [];
let voiceBlob = null;
let activeAudio = null;
let recordingTimer = null;
let isRecordingContribution = false;
let isPracticing = false;
let recognitionInstance = null;

// IndexedDB Constants
const DB_NAME = 'NamastePronounceDB';
const DB_VERSION = 1;
const STORE_NAME = 'contributions';

// Wait for DOM to load
document.addEventListener('DOMContentLoaded', () => {
  // Fetch Database
  fetchDatabase()
    .then(() => {
      // Initialize Database (IndexedDB)
      return initDatabase();
    })
    .then(() => {
      loadContributions();
      
      // Setup Theme Switcher
      initTheme();

      // Setup Navigation Tabs
      initTabs();

      // Setup Search and Autocomplete
      initSearch();

      // Setup Voice Practice Mode
      initPractice();

      // Setup Name Submission & Recording
      initContributionForm();

      // Audio Play Trigger
      const listenBtn = document.getElementById('listen-full-btn');
      if (listenBtn) {
        listenBtn.addEventListener('click', () => {
          if (activeName) {
            speakName(activeName.name, activeName.speechLang);
          }
        });
      }

      // Load a default name on startup if available
      if (INDIAN_NAMES_DATABASE.length > 0) {
        selectName(INDIAN_NAMES_DATABASE[0]);
      }
      
      // Hide loading overlay
      const overlay = document.getElementById('loading-overlay');
      if (overlay) {
        overlay.classList.add('d-none');
      }
    })
    .catch(err => {
      console.error("Initialization failed:", err);
      const overlayText = document.querySelector('#loading-overlay h4');
      if (overlayText) overlayText.textContent = "Error loading database. Make sure you are using an HTTP server or a raw GitHub URL.";
    });
});

/* ==========================================================================
   0. FETCH REMOTE DATABASE (GitHub)
   ========================================================================== */

function fetchDatabase() {
  // IMPORTANT: Replace this URL with your raw GitHub URL when deploying!
  // e.g., 'https://raw.githubusercontent.com/username/repo/main/database.json'
  const DATABASE_URL = 'database.json';
  
  return fetch(DATABASE_URL)
    .then(response => {
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      return response.json();
    })
    .then(data => {
      INDIAN_NAMES_DATABASE = data;
      console.log(`Loaded ${INDIAN_NAMES_DATABASE.length} names from database.`);
    });
}

/* ==========================================================================
   1. DATABASE & PERSISTENCE (IndexedDB)
   ========================================================================== */

function initDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onerror = (event) => reject(event.target.error);
    
    request.onsuccess = (event) => {
      db = event.target.result;
      resolve(db);
    };
    
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
  });
}

function saveContributionToDB(data) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("Database not initialized"));
      return;
    }
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.add(data);
    
    request.onsuccess = () => resolve(true);
    request.onerror = (event) => reject(event.target.error);
  });
}

function getContributionsFromDB() {
  return new Promise((resolve, reject) => {
    if (!db) {
      resolve([]);
      return;
    }
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();
    
    request.onsuccess = (event) => resolve(event.target.result);
    request.onerror = (event) => reject(event.target.error);
  });
}

function deleteContributionFromDB(id) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("Database not initialized"));
      return;
    }
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);
    
    request.onsuccess = () => resolve(true);
    request.onerror = (event) => reject(event.target.error);
  });
}

/* ==========================================================================
   2. THEME SWITCHING (Light / Dark)
   ========================================================================== */

function initTheme() {
  const themeSwitchBtn = document.getElementById('theme-toggle');
  const storedTheme = localStorage.getItem('theme') || 'light';
  
  setTheme(storedTheme);
  
  if (themeSwitchBtn) {
    themeSwitchBtn.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme');
      const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
      setTheme(newTheme);
    });
  }
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('theme', theme);
  
  const icon = document.querySelector('#theme-toggle span');
  if (icon) {
    icon.textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
  }
}

/* ==========================================================================
   3. NAVIGATION TABS (SPA Simulation)
   ========================================================================== */

function initTabs() {
  const navLinks = document.querySelectorAll('.nav-link-tab');
  const tabPanes = document.querySelectorAll('.tab-pane');
  
  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      
      // Remove active from all nav links
      navLinks.forEach(nav => nav.classList.remove('active'));
      
      // Add active to current nav link
      link.classList.add('active');
      
      // Hide all panes
      tabPanes.forEach(pane => {
        pane.classList.remove('active');
        pane.classList.add('d-none');
      });
      
      // Show corresponding pane
      const targetId = link.getAttribute('data-tab');
      const targetPane = document.getElementById(targetId);
      if (targetPane) {
        targetPane.classList.remove('d-none');
        targetPane.classList.add('active');
      }

      // Stop speech recognition if active when changing tabs
      stopPracticeMode();
      // Stop media recording if active
      if (isRecordingContribution) {
        stopRecordingContribution(false);
      }
    });
  });
}

/* ==========================================================================
   4. SEARCH ENGINE (Autocomplete & Selection)
   ========================================================================== */

function initSearch() {
  const searchInput = document.getElementById('name-search-input');
  const dropdown = document.getElementById('search-autocomplete-dropdown');
  const dirGrid = document.getElementById('directory-names-grid');
  const originFilter = document.getElementById('directory-origin-filter');
  const genderFilter = document.getElementById('directory-gender-filter');
  
  if (!searchInput || !dropdown) return;
  
  // Input event for typing autocomplete
  searchInput.addEventListener('input', () => {
    const query = searchInput.value.trim().toLowerCase();
    
    if (query.length === 0) {
      dropdown.style.display = 'none';
      return;
    }
    
    // Filter database
    const matches = INDIAN_NAMES_DATABASE.filter(item => 
      item.name.toLowerCase().includes(query) || 
      item.native.includes(query) ||
      item.origin.toLowerCase().includes(query)
    ).slice(0, 5); // Max 5 suggestions
    
    renderAutocomplete(matches, query);
  });
  
  // Close dropdown on click outside
  document.addEventListener('click', (e) => {
    if (!searchInput.contains(e.target) && !dropdown.contains(e.target)) {
      dropdown.style.display = 'none';
    }
  });

  // Autocomplete render helper
  function renderAutocomplete(matches, query) {
    dropdown.innerHTML = '';
    
    if (matches.length === 0) {
      const item = document.createElement('div');
      item.className = 'autocomplete-item text-muted';
      item.textContent = 'No matching Indian name found';
      dropdown.appendChild(item);
    } else {
      matches.forEach(match => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.innerHTML = `
          <span><strong>${match.name}</strong> <span class="devanagari-font ms-1">(${match.native})</span></span>
          <span class="badge-pill-origin">${match.origin}</span>
        `;
        item.addEventListener('click', () => {
          selectName(match);
          searchInput.value = '';
          dropdown.style.display = 'none';
        });
        dropdown.appendChild(item);
      });
    }

    dropdown.style.display = 'block';
  }

  // Setup Directory list rendering & filtering
  if (dirGrid && originFilter && genderFilter) {
    const renderDirectory = () => {
      const originVal = originFilter.value;
      const genderVal = genderFilter.value;
      
      dirGrid.innerHTML = '';
      
      const filtered = INDIAN_NAMES_DATABASE.filter(item => {
        const matchesOrigin = (originVal === 'all') || item.origin.toLowerCase().includes(originVal.toLowerCase());
        const matchesGender = (genderVal === 'all') || item.gender.toLowerCase() === genderVal.toLowerCase();
        return matchesOrigin && matchesGender;
      });

      if (filtered.length === 0) {
        dirGrid.innerHTML = `
          <div class="col-12 text-center py-5">
            <span class="material-symbols-outlined text-muted fs-1 mb-2">search_off</span>
            <p class="text-muted">No names fit these filters. Try adjusting them.</p>
          </div>
        `;
        return;
      }

      filtered.forEach(item => {
        const cardCol = document.createElement('div');
        cardCol.className = 'col-md-6 col-lg-4 mb-4';
        cardCol.innerHTML = `
          <div class="premium-card h-100 d-flex flex-col justify-content-between">
            <div>
              <div class="d-flex justify-content-between align-items-start mb-2">
                <h4 class="m-0 text-primary">${item.name}</h4>
                <span class="badge-pill-gender">${item.gender}</span>
              </div>
              <p class="devanagari-font fs-5 text-muted mb-2">${item.native}</p>
              <p class="text-secondary small mb-3"><strong>Phonetic:</strong> <code class="bg-light px-2 py-1 rounded text-primary">${item.phonetic}</code></p>
              <p class="text-secondary small mb-3"><strong>Meaning:</strong> ${item.meaning}</p>
            </div>
            <div class="d-flex gap-2 mt-3 pt-3 border-t">
              <span class="badge-pill-origin my-auto">${item.origin}</span>
              <button class="btn btn-sm btn-saffron ms-auto d-flex align-items-center gap-1 py-2 px-3 dir-play-btn">
                <span class="material-symbols-outlined fill">volume_up</span> Play
              </button>
            </div>
          </div>
        `;

        // Direct play button trigger
        cardCol.querySelector('.dir-play-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          speakName(item.name, item.speechLang);
        });

        // Click card to open in Home practicing page
        cardCol.querySelector('.premium-card').addEventListener('click', () => {
          selectName(item);
          // Go to home tab
          document.querySelector('[data-tab="tab-home"]').click();
        });

        dirGrid.appendChild(cardCol);
      });
    };

    originFilter.addEventListener('change', renderDirectory);
    genderFilter.addEventListener('change', renderDirectory);
    
    // Initial Render of Directory
    renderDirectory();
  }
}

// Display Name Details in UI
function selectName(item) {
  activeName = item;
  
  // Set texts
  document.getElementById('display-name-en').textContent = item.name;
  document.getElementById('display-name-native').textContent = item.native;
  document.getElementById('display-name-origin').textContent = item.origin;
  document.getElementById('display-name-gender').textContent = item.gender;
  document.getElementById('display-name-meaning').textContent = item.meaning;
  document.getElementById('display-name-phonetic').textContent = item.phonetic;
  document.getElementById('display-name-tips').textContent = item.tips;

  // Syllable breakdowns
  const syllableContainer = document.getElementById('syllables-chip-list');
  syllableContainer.innerHTML = '';
  
  item.syllables.forEach(syllable => {
    const chip = document.createElement('span');
    chip.className = 'syllable-chip';
    chip.innerHTML = `[${syllable.toUpperCase()}] <span class="material-symbols-outlined fs-6 ms-1">volume_up</span>`;
    chip.title = `Click to listen to syllable: ${syllable}`;
    chip.addEventListener('click', () => {
      speakSyllable(syllable, item.speechLang);
    });
    syllableContainer.appendChild(chip);
  });

  // (Listen button uses a single click listener bound in DOMContentLoaded)

  // Clear practice feedback box
  const feedbackBox = document.getElementById('practice-feedback-panel');
  if (feedbackBox) {
    feedbackBox.style.display = 'none';
  }
  
  // Stop practice recognition if it was active
  stopPracticeMode();
}

/* ==========================================================================
   5. TEXT-TO-SPEECH (SpeechSynthesis)
   ========================================================================== */

function speakName(text, langCode) {
  speakText(text, langCode, 0.85); // Standard speed for name
}

function speakSyllable(text, langCode) {
  speakText(text, langCode, 0.65); // Slower speed for syllable
}

function speakText(text, langCode, rate = 0.85) {
  if (!('speechSynthesis' in window)) {
    alert("Speech Synthesis is not supported in your browser.");
    return;
  }
  
  // Cancel any running speech
  window.speechSynthesis.cancel();
  
  const utterance = new SpeechSynthesisUtterance(text);
  
  // Find appropriate voices
  let voices = window.speechSynthesis.getVoices();
  
  // Custom logic to pick optimal Indian voice:
  // 1. Try exact voice for the specific language code (e.g. hi-IN, ta-IN, te-IN, bn-IN)
  // 2. Fallback to en-IN (Indian English) which has excellent phonetic pronunciations of Indian names
  // 3. Fallback to hi-IN general
  // 4. Default voice
  let selectedVoice = voices.find(v => v.lang.toLowerCase() === langCode.toLowerCase());
  
  if (!selectedVoice) {
    // Try Indian English (en-IN)
    selectedVoice = voices.find(v => v.lang.toLowerCase() === 'en-in');
  }
  if (!selectedVoice) {
    // Try Hindi general
    selectedVoice = voices.find(v => v.lang.toLowerCase().startsWith('hi-'));
  }
  if (!selectedVoice) {
    // Fallback to any Indian voice
    selectedVoice = voices.find(v => v.lang.includes('-IN') || v.lang.includes('_IN'));
  }

  if (selectedVoice) {
    utterance.voice = selectedVoice;
  }
  
  utterance.rate = rate;
  utterance.pitch = 1.0;
  
  // Trigger speech
  window.speechSynthesis.speak(utterance);
}

// SpeechSynthesis voices take a moment to load in some browsers, pre-trigger list retrieve
if ('speechSynthesis' in window) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}

/* ==========================================================================
   6. SPEECH RECOGNITION (Practice & Correction Mode)
   ========================================================================== */

function initPractice() {
  const micBtn = document.getElementById('practice-mic-btn');
  const feedbackBox = document.getElementById('practice-feedback-panel');
  
  if (!micBtn || !feedbackBox) return;

  // Check browser support
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    const errorMsg = document.createElement('div');
    errorMsg.className = 'alert alert-warning mt-3';
    errorMsg.innerHTML = `
      <span class="material-symbols-outlined me-1">warning</span>
      <strong>Speech Recognition not supported:</strong> Your browser does not support Speech Recognition. Try using <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.
    `;
    micBtn.disabled = true;
    micBtn.classList.add('opacity-50');
    micBtn.parentElement.appendChild(errorMsg);
    return;
  }

  micBtn.addEventListener('click', () => {
    if (isPracticing) {
      stopPracticeMode();
    } else {
      startPracticeMode(SpeechRecognition);
    }
  });
}

function startPracticeMode(SpeechRecognition) {
  if (!activeName) return;

  const micBtn = document.getElementById('practice-mic-btn');
  const micIcon = micBtn.querySelector('.material-symbols-outlined');
  const waveformContainer = document.getElementById('practice-waveform-container');
  const feedbackBox = document.getElementById('practice-feedback-panel');
  const waveformBars = document.querySelectorAll('#practice-waveform-container .waveform-bar');
  
  isPracticing = true;
  feedbackBox.style.display = 'none';

  // UI status update
  micBtn.classList.remove('btn-indigo');
  micBtn.classList.add('btn-danger');
  micIcon.textContent = 'stop';
  document.getElementById('practice-btn-text').textContent = 'Stop Listening';
  waveformContainer.classList.remove('d-none');
  
  // Start wave pulse animations
  waveformBars.forEach(bar => bar.classList.add('animated'));

  // Setup Web Speech Recognition
  recognitionInstance = new SpeechRecognition();
  
  // Direct languages: if Sanskrit or regional, guide recognition using speechLang
  recognitionInstance.lang = activeName.speechLang;
  recognitionInstance.interimResults = false;
  recognitionInstance.maxAlternatives = 1;

  recognitionInstance.onstart = () => {
    console.log("Speech recognition started using language:", recognitionInstance.lang);
  };

  recognitionInstance.onerror = (event) => {
    console.error("Speech recognition error:", event.error);
    if (event.error === 'no-speech') {
      showPracticeFeedback(false, "No speech detected. Please speak into the mic.", 0);
    } else if (event.error === 'not-allowed') {
      showPracticeFeedback(false, "Microphone permission was denied.", 0);
    } else {
      showPracticeFeedback(false, `Recognition error: ${event.error}`, 0);
    }
    stopPracticeMode();
  };

  recognitionInstance.onend = () => {
    stopPracticeMode();
  };

  recognitionInstance.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    console.log("Speech Recognition Transcript:", transcript);
    
    analyzePronunciation(transcript);
  };

  recognitionInstance.start();
}

function stopPracticeMode() {
  if (!isPracticing) return;
  isPracticing = false;

  const micBtn = document.getElementById('practice-mic-btn');
  if (micBtn) {
    micBtn.classList.remove('btn-danger');
    micBtn.classList.add('btn-indigo');
    const micIcon = micBtn.querySelector('.material-symbols-outlined');
    if (micIcon) micIcon.textContent = 'mic';
    
    const textNode = document.getElementById('practice-btn-text');
    if (textNode) textNode.textContent = 'Practice Pronunciation';
  }

  const waveformContainer = document.getElementById('practice-waveform-container');
  if (waveformContainer) {
    waveformContainer.classList.add('d-none');
  }

  const waveformBars = document.querySelectorAll('#practice-waveform-container .waveform-bar');
  waveformBars.forEach(bar => bar.classList.remove('animated'));

  if (recognitionInstance) {
    recognitionInstance.abort();
    recognitionInstance = null;
  }
}

// Speech Analysis logic (Levenshtein phonetic similarity)
function analyzePronunciation(transcript) {
  if (!activeName) return;

  const targetName = activeName.name.toLowerCase().trim();
  const targetNative = activeName.native.trim();
  const cleanTranscript = transcript.toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "").trim();

  // 1. Direct Text check
  let score = getSimilarity(targetName, cleanTranscript);
  
  // 2. Devanagari matching check (if browser transcribed directly in Devanagari characters)
  const isDevanagari = /[\u0900-\u097F]/.test(cleanTranscript);
  if (isDevanagari) {
    const devanagariScore = getSimilarity(targetNative, cleanTranscript);
    if (devanagariScore > score) {
      score = devanagariScore;
    }
  }

  // Define similarity thresholds
  // Speech engines sometimes transcribe slightly phonetically e.g., 'Anjali' as 'Unjolly' or 'and jelly'.
  // We can include a mapping or do phonetic syllable verification.
  // For standard purposes, score > 0.82 is an excellent phonetic match!
  const isCorrect = score >= 0.82;
  const matchPercent = Math.round(score * 100);

  showPracticeFeedback(isCorrect, transcript, matchPercent);
}

function showPracticeFeedback(isCorrect, transcript, scorePercent) {
  const feedbackBox = document.getElementById('practice-feedback-panel');
  if (!feedbackBox) return;

  feedbackBox.style.display = 'block';
  feedbackBox.className = `practice-feedback alert ${isCorrect ? 'alert-success' : 'alert-danger'} mt-4`;

  if (isCorrect) {
    feedbackBox.innerHTML = `
      <div class="d-flex gap-3">
        <div class="bg-success text-white p-2 rounded-circle my-auto d-flex align-items-center justify-content-center" style="width: 40px; height: 40px;">
          <span class="material-symbols-outlined fill text-white">check_circle</span>
        </div>
        <div>
          <h5 class="alert-heading font-bold mb-1">Excellent Pronunciation!</h5>
          <p class="m-0 small">Matched: <strong>${scorePercent}%</strong>. We captured: <em>"${transcript}"</em> which corresponds perfectly to the name <strong>${activeName.name}</strong>.</p>
        </div>
      </div>
    `;
  } else {
    // Highlight corrections
    feedbackBox.innerHTML = `
      <div class="d-flex gap-3 align-items-start">
        <div class="bg-danger text-white p-2 rounded-circle mt-1 d-flex align-items-center justify-content-center" style="width: 40px; height: 40px; flex-shrink: 0;">
          <span class="material-symbols-outlined text-white">mic_off</span>
        </div>
        <div>
          <h5 class="alert-heading font-bold mb-1">Let's Adjust Pronunciation</h5>
          <p class="mb-2 small">We captured: <span class="bg-light text-danger font-bold px-2 py-0.5 rounded">"${transcript}"</span> (Match rate: ${scorePercent}%).</p>
          <div class="bg-white text-dark p-3 rounded border mb-2 small shadow-sm">
            <p class="mb-2"><strong>How to correct:</strong></p>
            <div class="d-flex flex-wrap gap-1 mb-2">
              ${activeName.syllables.map(s => `<span class="bg-primary text-white px-2 py-0.5 rounded-pill font-bold" style="font-size:0.75rem">${s.toUpperCase()}</span>`).join(' - ')}
            </div>
            <p class="m-0 text-muted"><strong>Tip:</strong> ${activeName.tips}</p>
          </div>
          <button class="btn btn-sm btn-saffron d-flex align-items-center gap-1 py-2 mt-2" onclick="speakName('${activeName.name}', '${activeName.speechLang}')">
            <span class="material-symbols-outlined fill">volume_up</span> Listen Again
          </button>
        </div>
      </div>
    `;
  }
}

// Levenshtein Edit Distance
function getEditDistance(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const matrix = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          Math.min(
            matrix[i][j - 1] + 1, // insertion
            matrix[i - 1][j] + 1  // deletion
          )
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function getSimilarity(s1, s2) {
  const longer = s1.length > s2.length ? s1 : s2;
  const shorter = s1.length > s2.length ? s2 : s1;
  const longerLength = longer.length;
  if (longerLength === 0) return 1.0;
  return (longerLength - getEditDistance(longer, shorter)) / parseFloat(longerLength);
}

/* ==========================================================================
   7. SUBMIT NAME & AUDIO RECORDER
   ========================================================================== */

function initContributionForm() {
  const recordBtn = document.getElementById('record-voice-btn');
  const stopBtn = document.getElementById('stop-voice-btn');
  const playBtn = document.getElementById('play-voice-btn');
  const deleteBtn = document.getElementById('delete-voice-btn');
  const waveformContainer = document.getElementById('contrib-waveform-container');
  const waveformBars = document.querySelectorAll('#contrib-waveform-container .waveform-bar');
  const statusLabel = document.getElementById('contrib-record-status');
  
  const submitForm = document.getElementById('name-contribution-form');

  if (!recordBtn) return;

  // Toggle Recording Status
  recordBtn.addEventListener('click', startRecordingContribution);
  stopBtn.addEventListener('click', () => stopRecordingContribution(true));
  playBtn.addEventListener('click', playContributionRecording);
  deleteBtn.addEventListener('click', deleteContributionRecording);

  // Setup Export & Import Buttons
  const exportBtn = document.getElementById('export-contrib-btn');
  const importBtn = document.getElementById('import-contrib-btn');
  const fileInput = document.getElementById('import-file-input');

  if (exportBtn) {
    exportBtn.addEventListener('click', exportContributions);
  }
  if (importBtn && fileInput) {
    importBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) {
        importContributions(e.target.files[0]);
        fileInput.value = ''; // reset
      }
    });
  }

  // Form Submit Action
  if (submitForm) {
    submitForm.addEventListener('submit', (e) => {
      e.preventDefault();
      
      const nameEn = document.getElementById('contrib-name-en').value.trim();
      const nameNative = document.getElementById('contrib-name-native').value.trim();
      const origin = document.getElementById('contrib-origin').value;
      const phonetic = document.getElementById('contrib-phonetic').value.trim();
      const meaning = document.getElementById('contrib-meaning').value.trim();

      if (!nameEn || !origin || !phonetic) {
        alert("Please fill out all required fields (Name, Origin, and Phonetics).");
        return;
      }

      if (!voiceBlob) {
        alert("Please record your voice pronunciation before submitting.");
        return;
      }

      // Compile data
      const newContribution = {
        name: nameEn,
        native: nameNative || nameEn, // fallback to English spelling if blank
        origin: origin,
        phonetic: phonetic,
        meaning: meaning || "Contribution by community member.",
        audioBlob: voiceBlob,
        date: new Date().toISOString()
      };

      // Save to IndexedDB
      saveContributionToDB(newContribution)
        .then(() => {
          alert("Contribution submitted successfully!");
          // Reset form and recording states
          submitForm.reset();
          deleteContributionRecording();
          // Reload contribution directory listing
          loadContributions();
        })
        .catch(err => {
          console.error("Error saving contribution:", err);
          alert("Failed to submit contribution. Please try again.");
        });
    });
  }

  // Start Media Capture
  function startRecordingContribution() {
    recordedChunks = [];
    voiceBlob = null;
    isRecordingContribution = true;

    // Check media support
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert("Voice recording is not supported in this browser.");
      isRecordingContribution = false;
      return;
    }

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        mediaRecorder = new MediaRecorder(stream);
        
        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            recordedChunks.push(event.data);
          }
        };

        mediaRecorder.onstop = () => {
          voiceBlob = new Blob(recordedChunks, { type: 'audio/webm' });
          console.log("Audio recording saved successfully. Size:", voiceBlob.size);
          
          // Disable recording streams
          stream.getTracks().forEach(track => track.stop());
          
          // Update UI buttons
          recordBtn.classList.add('d-none');
          stopBtn.classList.add('d-none');
          playBtn.classList.remove('d-none');
          deleteBtn.classList.remove('d-none');
          
          statusLabel.textContent = "Recording captured successfully! Review below.";
        };

        // Start Recording
        mediaRecorder.start();
        
        // Update UI
        recordBtn.classList.add('d-none');
        stopBtn.classList.remove('d-none');
        waveformContainer.classList.remove('opacity-20');
        waveformContainer.classList.add('opacity-100');
        statusLabel.textContent = "Recording in progress... (Speak clearly)";
        
        // Mock visualizer animation heights fluctuation
        waveformBars.forEach(bar => bar.classList.add('animated'));

        // Max recording limit: 10s
        recordingTimer = setTimeout(() => {
          if (isRecordingContribution) {
            stopRecordingContribution(true);
          }
        }, 10000);
      })
      .catch(err => {
        console.error("Mic access denied or error:", err);
        alert("Failed to access your microphone. Please enable mic permissions.");
        isRecordingContribution = false;
      });
  }

  function stopRecordingContribution(keep = true) {
    if (!isRecordingContribution) return;
    isRecordingContribution = false;

    if (recordingTimer) clearTimeout(recordingTimer);

    // Stop animated visualizer heights
    waveformBars.forEach(bar => bar.classList.remove('animated'));
    waveformContainer.classList.remove('opacity-100');
    waveformContainer.classList.add('opacity-20');

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      if (keep) {
        mediaRecorder.stop();
      } else {
        // Discard recording stream directly without triggering storage
        mediaRecorder.onstop = null;
        mediaRecorder.stop();
        mediaRecorder.stream.getTracks().forEach(track => track.stop());
        deleteContributionRecording();
      }
    }
  }

  function playContributionRecording() {
    if (!voiceBlob) return;
    
    // Stop any active audio play
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }

    const audioUrl = URL.createObjectURL(voiceBlob);
    activeAudio = new Audio(audioUrl);
    
    // Animation visualizer while playing
    waveformBars.forEach(bar => bar.classList.add('animated'));
    waveformContainer.classList.remove('opacity-20');
    waveformContainer.classList.add('opacity-100');
    statusLabel.textContent = "Playing back your recording...";

    activeAudio.onended = () => {
      waveformBars.forEach(bar => bar.classList.remove('animated'));
      waveformContainer.classList.remove('opacity-100');
      waveformContainer.classList.add('opacity-20');
      statusLabel.textContent = "Finished playback. Click play to listen again.";
    };
    
    activeAudio.play();
  }

  function deleteContributionRecording() {
    // Cancel current play
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
    
    voiceBlob = null;
    recordedChunks = [];
    isRecordingContribution = false;

    // Reset Buttons
    recordBtn.classList.remove('d-none');
    stopBtn.classList.add('d-none');
    playBtn.classList.add('d-none');
    deleteBtn.classList.add('d-none');
    
    waveformBars.forEach(bar => bar.classList.remove('animated'));
    waveformContainer.classList.remove('opacity-100');
    waveformContainer.classList.add('opacity-20');
    statusLabel.textContent = "Click record to start";
  }
}

// Load and Render Contributions list
function loadContributions() {
  const container = document.getElementById('contributed-names-list');
  if (!container) return;

  getContributionsFromDB()
    .then(list => {
      container.innerHTML = '';
      
      if (list.length === 0) {
        container.innerHTML = `
          <div class="col-12 text-center py-4 border border-dashed rounded-lg bg-light">
            <span class="material-symbols-outlined text-muted fs-2 mb-1">record_voice_over</span>
            <p class="text-muted m-0 small">No contributions yet. Be the first to submit a name!</p>
          </div>
        `;
        return;
      }

      // Sort by date newest first
      list.sort((a, b) => new Date(b.date) - new Date(a.date));

      list.forEach(item => {
        const card = document.createElement('div');
        card.className = 'contribution-card mb-3';
        card.innerHTML = `
          <div class="d-flex justify-content-between align-items-start">
            <div>
              <h5 class="text-primary m-0">${item.name} <span class="devanagari-font text-muted fs-6">(${item.native})</span></h5>
              <span class="badge-pill-origin mt-1 d-inline-block" style="font-size: 0.75rem;">${item.origin}</span>
            </div>
            <button class="btn btn-sm btn-outline-danger border-0 p-1 delete-contrib-btn" title="Delete Contribution">
              <span class="material-symbols-outlined fs-5">delete</span>
            </button>
          </div>
          <div class="mt-2 text-secondary small">
            <p class="m-0"><strong>Phonetics:</strong> <code>${item.phonetic}</code></p>
            <p class="m-0 text-truncate"><strong>Meaning:</strong> ${item.meaning}</p>
          </div>
          <div class="d-flex justify-content-between align-items-center mt-3 pt-2 border-t">
            <span class="text-muted style-date" style="font-size:0.7rem;">${new Date(item.date).toLocaleDateString()}</span>
            <button class="btn btn-sm btn-teal-outline d-flex align-items-center gap-1 py-1 px-3 play-contrib-btn">
              <span class="material-symbols-outlined fs-6 fill">play_arrow</span> Play Voice
            </button>
          </div>
        `;

        // Play recorded voice event
        card.querySelector('.play-contrib-btn').addEventListener('click', () => {
          if (!item.audioBlob) return;
          
          if (activeAudio) {
            activeAudio.pause();
          }

          const url = URL.createObjectURL(item.audioBlob);
          activeAudio = new Audio(url);
          activeAudio.play();
        });

        // Delete contribution event
        card.querySelector('.delete-contrib-btn').addEventListener('click', () => {
          if (confirm(`Are you sure you want to delete the contribution for "${item.name}"?`)) {
            deleteContributionFromDB(item.id)
              .then(() => {
                loadContributions();
              })
              .catch(err => {
                console.error("Error deleting contribution:", err);
              });
          }
        });

        container.appendChild(card);
      });
    })
    .catch(err => {
      console.error("Error reading contributions:", err);
    });
}

/* ==========================================================================
   8. FILE PORTABILITY (Export/Import)
   ========================================================================== */

// Convert all IndexedDB submissions into portable base64 JSON
function exportContributions() {
  getContributionsFromDB().then(list => {
    if (list.length === 0) {
      alert("No contributions to export yet.");
      return;
    }
    
    // Convert audio blobs to base64 data URLs for JSON serialization
    const promises = list.map(item => {
      return new Promise(resolve => {
        const reader = new FileReader();
        reader.onloadend = () => {
          resolve({
            name: item.name,
            native: item.native,
            origin: item.origin,
            phonetic: item.phonetic,
            meaning: item.meaning,
            date: item.date,
            audioBase64: reader.result
          });
        };
        if (item.audioBlob) {
          reader.readAsDataURL(item.audioBlob);
        } else {
          resolve({ ...item, audioBase64: null });
        }
      });
    });
    
    Promise.all(promises).then(serialized => {
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(serialized));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", "namaste_pronounce_contributions.json");
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    });
  }).catch(err => {
    console.error("Export error:", err);
    alert("Export failed.");
  });
}

// Load external JSON contributions file back to local browser IndexedDB
function importContributions(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const list = JSON.parse(e.target.result);
      if (!Array.isArray(list)) throw new Error("File content is not an array");
      
      const promises = list.map(item => {
        let audioBlob = null;
        if (item.audioBase64) {
          const arr = item.audioBase64.split(',');
          const mime = arr[0].match(/:(.*?);/)[1];
          const bstr = atob(arr[1]);
          let n = bstr.length;
          const u8arr = new Uint8Array(n);
          while (n--) {
            u8arr[n] = bstr.charCodeAt(n);
          }
          audioBlob = new Blob([u8arr], { type: mime });
        }
        
        return saveContributionToDB({
          name: item.name,
          native: item.native,
          origin: item.origin,
          phonetic: item.phonetic,
          meaning: item.meaning,
          date: item.date || new Date().toISOString(),
          audioBlob: audioBlob
        });
      });
      
      Promise.all(promises).then(() => {
        alert("Submissions imported successfully!");
        loadContributions();
      });
    } catch (err) {
      alert("Failed to import. Make sure file format matches Namaste Pronounce JSON.");
      console.error(err);
    }
  };
  reader.readAsText(file);
}
