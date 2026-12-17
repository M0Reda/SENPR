import { useState, useEffect, useMemo, useRef } from 'react';
import api from '../services/api';
import pixieService from '../services/pixieService';

const formatSemesterHeading = (termSeason, academicYear) => {
  const season = termSeason || 'Term';
  const year = (academicYear || '').replace('-', '/');
  return `${season} ${year}`.trim();
};

const gradeBadgeStyle = (grade) => {
  if (!grade) return { background: '#edf2f7', color: '#4a5568' };
  if (grade.startsWith('A')) return { background: '#d1fae5', color: '#065f46' };
  if (grade.startsWith('B')) return { background: '#dbeafe', color: '#1e40af' };
  if (grade.startsWith('C')) return { background: '#fef3c7', color: '#92400e' };
  if (grade.startsWith('D')) return { background: '#ffedd5', color: '#9a3412' };
  if (grade === 'F') return { background: '#fee2e2', color: '#991b1b' };
  return { background: '#edf2f7', color: '#4a5568' };
};

// AASTMT 4.0 scale (quality points per credit hour)
const GRADE_POINTS = {
  'A+': 4.0,
  'A': 3.833,
  'A-': 3.667,
  'B+': 3.333,
  'B': 3.0,
  'B-': 2.667,
  'C+': 2.333,
  'C': 2.0,
  'C-': 1.667,
  'D+': 1.333,
  'D': 1.0,
  'F': 0.0
};

const standingFromGpa = (gpa) => {
  if (gpa >= 3.7) return 'Excellent';
  if (gpa >= 3.3) return 'Very Good';
  if (gpa >= 2.7) return 'Good';
  if (gpa >= 2.0) return 'Pass';
  return 'Academic Probation';
};

const DAYS_ORDER = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

const StudentDashboard = () => {
  // 'home' | 'results' | 'schedule' | 'gpa' | 'guidance' | 'roadmap'
  const [activeService, setActiveService] = useState('home');
  const [student, setStudent] = useState(null);
  const [enrollments, setEnrollments] = useState([]);
  const [transcript, setTranscript] = useState([]);
  const [schedule, setSchedule] = useState([]);
  const [allCourses, setAllCourses] = useState([]);
  const [prerequisites, setPrerequisites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Course Roadmap state
  const [selectedRoadmapCode, setSelectedRoadmapCode] = useState(null);
  const [roadmapFilter, setRoadmapFilter] = useState('all'); // 'all' | 'available' | 'locked' | 'inprogress' | 'passed'
  const [roadmapSearch, setRoadmapSearch] = useState('');

  // GPA Calculator rows
  const [gpaRows, setGpaRows] = useState([]);

  // Selected semester tab in Student Results slide bar
  const [selectedSemesterKey, setSelectedSemesterKey] = useState(null);
  const sliderRef = useRef(null);

  // Floating Pixi chatbot state
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: 'Hello! I am Pixi, your academic advising assistant. Ask me about your GPA, standing, remaining credits, schedule, current marks, or advisor.'
    }
  ]);

  useEffect(() => {
    const goHome = () => setActiveService('home');
    window.addEventListener('portal-go-home', goHome);
    window.addEventListener('student-portal-home', goHome);
    return () => {
      window.removeEventListener('portal-go-home', goHome);
      window.removeEventListener('student-portal-home', goHome);
    };
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [studentsRes, enrollmentsRes, coursesRes, prereqsRes] = await Promise.all([
          api.get('/students'),
          api.get('/enrollments'),
          api.get('/courses'),
          api.get('/courses/prerequisites')
        ]);

        const myStudent = studentsRes.data[0] || null;
        const myEnrollments = enrollmentsRes.data || [];
        const catalog = coursesRes.data || [];

        setStudent(myStudent);
        setEnrollments(myEnrollments);
        setAllCourses(catalog);
        setPrerequisites(prereqsRes.data || []);

        // Pre-fill GPA Calculator strictly with current semester enrolled courses
        const courseCreditsMap = new Map(catalog.map((c) => [c.code, c.creditHours]));
        setGpaRows(
          myEnrollments.map((e, i) => ({
            id: `cur-${i}`,
            code: e.courseCode,
            title: e.courseTitle,
            credits: courseCreditsMap.get(e.courseCode) ?? 3,
            grade: 'B+'
          }))
        );

        if (myStudent?.id) {
          const [transcriptRes, scheduleRes] = await Promise.all([
            api.get(`/students/${myStudent.id}/transcript`),
            api.get(`/students/${myStudent.id}/schedule`)
          ]);
          setTranscript(transcriptRes.data || []);
          setSchedule(scheduleRes.data || []);
        }
        setError('');
      } catch (err) {
        setError('Failed to load student portal data.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  // Group completed transcript courses by semester (Fall 20XX/20XX, Spring 20XX/20XX, Summer 20XX/20XX)
  const semesterGroups = useMemo(() => {
    const map = new Map();
    for (const row of transcript) {
      const key = `${row.termOrder}|${row.termSeason}|${row.academicYear}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          termOrder: row.termOrder,
          termSeason: row.termSeason,
          academicYear: row.academicYear,
          title: formatSemesterHeading(row.termSeason, row.academicYear),
          courses: []
        });
      }
      map.get(key).courses.push(row);
    }
    return Array.from(map.values()).sort((a, b) => b.termOrder - a.termOrder);
  }, [transcript]);

  // Combined list of semester tabs for the top slide bar (current in-progress + completed semesters)
  const semesterTabs = useMemo(() => {
    const tabs = [];
    if (enrollments.length > 0) {
      tabs.push({
        key: 'CURRENT_TERM',
        title: 'Fall 2026/2027',
        subtitle: `${enrollments.length} In Progress`,
        isCurrent: true
      });
    }
    for (const sem of semesterGroups) {
      const credits = sem.courses.reduce((sum, c) => sum + (c.creditHours || 0), 0);
      tabs.push({
        key: sem.key,
        title: sem.title,
        subtitle: `${sem.courses.length} Courses · ${credits} cr`,
        isCurrent: false,
        sem
      });
    }
    return tabs;
  }, [enrollments, semesterGroups]);

  useEffect(() => {
    if (semesterTabs.length > 0 && !semesterTabs.some((t) => t.key === selectedSemesterKey)) {
      setSelectedSemesterKey(semesterTabs[0].key);
    }
  }, [semesterTabs, selectedSemesterKey]);

  const scrollSemesters = (direction) => {
    if (!sliderRef.current) return;
    sliderRef.current.scrollBy({ left: direction * 320, behavior: 'smooth' });
  };

  // Group schedule by day of week
  const scheduleByDay = useMemo(() => {
    const grouped = {};
    for (const day of DAYS_ORDER) grouped[day] = [];
    for (const item of schedule) {
      if (!grouped[item.dayOfWeek]) grouped[item.dayOfWeek] = [];
      grouped[item.dayOfWeek].push(item);
    }
    return DAYS_ORDER.filter((d) => grouped[d].length > 0).map((d) => ({
      day: d,
      sessions: grouped[d]
    }));
  }, [schedule]);

  // Guidance Transcript: all curriculum courses grouped by Recommended Term (1..10 + Elective) with live status
  const guidanceTerms = useMemo(() => {
    const latestTranscriptByCode = new Map();
    // transcript is ordered DESC by termOrder, so first occurrence is latest attempt
    for (const t of transcript) {
      if (!latestTranscriptByCode.has(t.courseCode)) {
        latestTranscriptByCode.set(t.courseCode, t);
      }
    }
    const inProgressCodes = new Set(enrollments.map((e) => e.courseCode));

    const map = new Map();
    for (const c of allCourses) {
      const termKey = c.recommendedTerm || 'Elective';
      if (!map.has(termKey)) map.set(termKey, []);

      const tr = latestTranscriptByCode.get(c.code);
      let status = 'Remaining';
      let grade = null;
      if (inProgressCodes.has(c.code)) {
        status = 'In Progress';
      } else if (tr) {
        status = tr.status; // Passed | Failed | Retaken
        grade = tr.grade;
      }

      map.get(termKey).push({
        ...c,
        status,
        grade
      });
    }

    const keys = Array.from(map.keys()).sort((a, b) => {
      const na = parseInt(a, 10);
      const nb = parseInt(b, 10);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      if (!isNaN(na)) return -1;
      if (!isNaN(nb)) return 1;
      return a.localeCompare(b);
    });

    return keys.map((k) => ({
      termKey: k,
      title: isNaN(parseInt(k, 10)) ? 'Elective Courses' : `Semester ${k}`,
      courses: map.get(k)
    }));
  }, [allCourses, transcript, enrollments]);

  // Course Roadmap: prerequisite graph (requires & unlocks) + eligibility per course
  const roadmapData = useMemo(() => {
    const courseByCode = new Map(allCourses.map((c) => [c.code, c]));
    const prereqsOf = new Map(); // code -> [prereqCode]
    const unlocksOf = new Map(); // code -> [nextCourseCode]

    for (const p of prerequisites) {
      if (!prereqsOf.has(p.courseCode)) prereqsOf.set(p.courseCode, []);
      prereqsOf.get(p.courseCode).push(p.prereqCourseCode);

      if (!unlocksOf.has(p.prereqCourseCode)) unlocksOf.set(p.prereqCourseCode, []);
      unlocksOf.get(p.prereqCourseCode).push(p.courseCode);
    }

    const passedCodes = new Set(
      transcript.filter((t) => t.status === 'Passed').map((t) => t.courseCode)
    );
    const failedCodes = new Set(
      transcript.filter((t) => t.status === 'Failed').map((t) => t.courseCode)
    );
    const inProgressCodes = new Set(enrollments.map((e) => e.courseCode));

    const getTransitive = (startCode, graphMap) => {
      const visited = new Set();
      const stack = [...(graphMap.get(startCode) || [])];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!visited.has(cur)) {
          visited.add(cur);
          for (const nxt of graphMap.get(cur) || []) stack.push(nxt);
        }
      }
      return visited;
    };

    const REQUIRED_ELECTIVES = 6;
    const electiveCourses = allCourses.filter((c) => c.courseType === 'Elective');
    const electivesCompletedOrInProgress = electiveCourses.filter(
      (c) => passedCodes.has(c.code) || inProgressCodes.has(c.code)
    ).length;
    const electivesFulfilled = electivesCompletedOrInProgress >= REQUIRED_ELECTIVES;

    const enrichedByCode = new Map();
    for (const c of allCourses) {
      const reqs = prereqsOf.get(c.code) || [];
      const unlocks = unlocksOf.get(c.code) || [];
      const missingReqs = reqs.filter((r) => !passedCodes.has(r));

      let state = 'available';
      if (passedCodes.has(c.code)) state = 'passed';
      else if (inProgressCodes.has(c.code)) state = 'inprogress';
      else if (failedCodes.has(c.code)) state = 'failed';
      else if (c.courseType === 'Elective' && electivesFulfilled) state = 'not_needed';
      else if (missingReqs.length > 0) state = 'locked';

      enrichedByCode.set(c.code, {
        ...c,
        prereqs: reqs,
        unlocks,
        missingReqs,
        state
      });
    }

    const selectedPrereqChain = selectedRoadmapCode ? getTransitive(selectedRoadmapCode, prereqsOf) : new Set();
    const selectedUnlockChain = selectedRoadmapCode ? getTransitive(selectedRoadmapCode, unlocksOf) : new Set();

    return {
      courseByCode,
      enrichedByCode,
      passedCodes,
      selectedPrereqChain,
      selectedUnlockChain,
      electivesCompletedOrInProgress,
      electivesFulfilled,
      requiredElectives: REQUIRED_ELECTIVES
    };
  }, [allCourses, prerequisites, transcript, enrollments, selectedRoadmapCode]);

  // GPA Calculator live computation
  const gpaCalc = useMemo(() => {
    const termCredits = gpaRows.reduce((sum, r) => sum + (Number(r.credits) || 0), 0);
    const termPoints = gpaRows.reduce(
      (sum, r) => sum + (Number(r.credits) || 0) * (GRADE_POINTS[r.grade] ?? 0),
      0
    );
    const termGpa = termCredits > 0 ? termPoints / termCredits : 0;

    const prevCredits = student?.totalCreditsCompleted || 0;
    const prevGpa = student?.gpa ?? 0;
    const totalCredits = prevCredits + termCredits;
    const projectedGpa =
      totalCredits > 0 ? (prevCredits * prevGpa + termPoints) / totalCredits : termGpa;

    return {
      termCredits,
      termGpa,
      totalCredits,
      projectedGpa,
      projectedStanding: standingFromGpa(projectedGpa)
    };
  }, [gpaRows, student]);

  const updateGpaGrade = (id, grade) => {
    setGpaRows((prev) => prev.map((r) => (r.id === id ? { ...r, grade } : r)));
  };

  // Pixie is powered by EduBot (backend LLM advisor). This local generator is only
  // a fallback when the EduBot service cannot be reached.
  const buildBotReply = (question) => {
    const q = question.toLowerCase();
    if (!student) return 'Your student profile is still loading. Please try again in a moment.';

    const remainingCredits = Math.max(0, 180 - (student.totalCreditsCompleted || 0));

    if (q.includes('gpa') || q.includes('standing') || q.includes('probation')) {
      return `Your current cumulative GPA is ${student.gpa != null ? student.gpa.toFixed(1) : 'N/A'} / 4.0.\nAcademic Standing: ${student.standingStatus}\nLevel: Semester ${student.currentSemesterLevel} (${student.enrollmentPhase}).`;
    }
    if (q.includes('credit') || q.includes('graduat')) {
      return `You have completed ${student.totalCreditsCompleted} out of 180 credit hours.\nRemaining credits to graduate: ${remainingCredits} credit hours.`;
    }
    if (q.includes('schedule') || q.includes('timetable') || q.includes('class')) {
      if (schedule.length === 0) return 'You have no classes scheduled for the current semester.';
      const lines = schedule.map(
        (s) => `• ${s.dayOfWeek} ${s.startTime}-${s.endTime}: ${s.courseCode} (${s.sessionType}) — ${s.building}, ${s.roomNumber}`
      );
      return `Your Fall 2026/2027 weekly schedule:\n${lines.join('\n')}`;
    }
    if (q.includes('advisor') || q.includes('contact')) {
      return `Your assigned academic advisor is ${student.advisorName} (ID: ${student.advisorId}).`;
    }
    if (q.includes('mark') || q.includes('current') || q.includes('this semester')) {
      if (enrollments.length === 0) return 'You have no in-progress courses registered for Fall 2026/2027.';
      const lines = enrollments.map(
        (e) => `• ${e.courseCode} (${e.courseTitle}): 7th Week = ${e.seventhWeekScore ?? '-'}/30, 12th Week = ${e.twelfthWeekScore ?? '-'}/20`
      );
      return `Here are your Fall 2026/2027 in-progress marks:\n${lines.join('\n')}`;
    }
    if (q.includes('fail') || q.includes('repeat') || q.includes('retake')) {
      const failed = transcript.filter((t) => t.status === 'Failed');
      if (failed.length === 0) return 'Great news! You have no outstanding failed courses to repeat.';
      const lines = failed.map((t) => `• ${t.courseCode} (${t.courseTitle}) — ${formatSemesterHeading(t.termSeason, t.academicYear)}`);
      return `Outstanding failed courses to repeat:\n${lines.join('\n')}`;
    }

    return `I can help with your academic record, ${student.fullName}!\nTry asking about:\n• Your GPA & academic standing\n• Credits completed (${student.totalCreditsCompleted}/180)\n• Weekly class schedule\n• Current Fall 2026/2027 marks\n• Failed courses or your advisor`;
  };

  const sendMessage = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || chatBusy) return;
    setChatInput('');
    setChatBusy(true);
    setMessages((prev) => [...prev, { sender: 'user', text: trimmed }, { sender: 'bot', text: 'Pixie is thinking…', pending: true }]);
    let reply;
    try {
      reply = await pixieService.ask(trimmed);
    } catch (err) {
      reply = `${err.message}\n\n(Offline answer)\n${buildBotReply(trimmed)}`;
    }
    setMessages((prev) => [...prev.filter((m) => !m.pending), { sender: 'bot', text: reply }]);
    setChatBusy(false);
  };

  const handleChatSubmit = (e) => {
    e.preventDefault();
    sendMessage(chatInput);
  };

  if (loading) {
    return (
      <div className="container">
        <p>Loading student portal...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container">
        <p style={{ color: 'var(--danger)' }}>{error}</p>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="container">
        <p>No student profile found.</p>
      </div>
    );
  }

  const progressPct = Math.min(100, Math.round(((student.totalCreditsCompleted || 0) / 180) * 100));

  return (
    <div className="student-portal-shell">
      {/* LEFT SIDEBAR: Services List */}
      <aside className="portal-sidebar">
        <div className="portal-sidebar-title">Student Services</div>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'home' ? 'active' : ''}`}
          onClick={() => setActiveService('home')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 9.5V20h14V9.5" />
          </svg>
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'results' ? 'active' : ''}`}
          onClick={() => setActiveService('results')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 19h16" />
            <path d="M7 15v-5" />
            <path d="M12 15V6" />
            <path d="M17 15v-8" />
          </svg>
          <span>Student Results</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'schedule' ? 'active' : ''}`}
          onClick={() => setActiveService('schedule')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
          <span>Student Schedule</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'gpa' ? 'active' : ''}`}
          onClick={() => setActiveService('gpa')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="2" width="16" height="20" rx="2" />
            <path d="M8 6h8M8 10h2M14 10h2M8 14h2M14 14h2M8 18h8" />
          </svg>
          <span>GPA Calculator</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'guidance' ? 'active' : ''}`}
          onClick={() => setActiveService('guidance')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            <path d="M8 7h8M8 11h6" />
          </svg>
          <span>Guidance Transcript</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'roadmap' ? 'active' : ''}`}
          onClick={() => setActiveService('roadmap')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="5" cy="6" r="2.5" />
            <circle cx="19" cy="6" r="2.5" />
            <circle cx="12" cy="18" r="2.5" />
            <path d="M7.5 6h9M6.2 8.2L10.8 15.8M17.8 8.2L13.2 15.8" />
          </svg>
          <span>Course Roadmap</span>
        </button>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className="portal-main">
        {/* 1. HOMEPAGE: Full-Page Service Cards */}
        {activeService === 'home' && (
          <div className="services-home-wrapper">
            <div className="services-home-header">
              <h1>Welcome, {student.fullName}</h1>
              <p>Choose a service below or from the left menu to get started.</p>
            </div>

            <div className="services-big-grid">
              <button
                type="button"
                className="service-big-card"
                onClick={() => setActiveService('results')}
              >
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M4 19h16" />
                    <path d="M7 15v-5" />
                    <path d="M12 15V5" />
                    <path d="M17 15v-8" />
                  </svg>
                </div>
                <h2>Student Results</h2>
                <p>View your Academic Status, current semester marks, and completed courses by semester.</p>
              </button>

              <button
                type="button"
                className="service-big-card"
                onClick={() => setActiveService('schedule')}
              >
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <path d="M16 2v4M8 2v4M3 10h18" />
                    <path d="M8 14h3M14 14h2M8 18h6" />
                  </svg>
                </div>
                <h2>Student Schedule</h2>
                <p>Check your weekly Fall 2026/2027 lecture and lab timetable, rooms, and instructors.</p>
              </button>

              <button
                type="button"
                className="service-big-card"
                onClick={() => setActiveService('gpa')}
              >
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="4" y="2" width="16" height="20" rx="2" />
                    <path d="M8 6h8M8 10h2M14 10h2M8 14h2M14 14h2M8 18h8" />
                  </svg>
                </div>
                <h2>GPA Calculator</h2>
                <p>Simulate expected grades to project your Term GPA, Cumulative GPA, and standing.</p>
              </button>

              <button
                type="button"
                className="service-big-card"
                onClick={() => setActiveService('guidance')}
              >
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                    <path d="M8 7h8M8 11h6" />
                  </svg>
                </div>
                <h2>Guidance Transcript</h2>
                <p>Track your 180-credit Computer Engineering degree plan across all 10 semesters and electives.</p>
              </button>

              <button
                type="button"
                className="service-big-card"
                onClick={() => setActiveService('roadmap')}
              >
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <circle cx="5" cy="6" r="2.5" />
                    <circle cx="19" cy="6" r="2.5" />
                    <circle cx="12" cy="18" r="2.5" />
                    <path d="M7.5 6h9M6.2 8.2L10.8 15.8M17.8 8.2L13.2 15.8" />
                  </svg>
                </div>
                <h2>Course Roadmap</h2>
                <p>Explore subjects by semester and see which courses require prerequisites and open the next ones.</p>
              </button>
            </div>
          </div>
        )}

        {/* 2. STUDENT RESULTS SERVICE */}
        {activeService === 'results' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '1.5rem', fontSize: '1.85rem' }}>
              Student Results
            </h2>

            {/* Top Horizontal Semester Slide Bar */}
            {semesterTabs.length > 0 && (
              <div className="semester-slider-wrap">
                <button
                  type="button"
                  className="semester-slider-arrow"
                  onClick={() => scrollSemesters(-1)}
                  aria-label="Scroll semesters left"
                >
                  ‹
                </button>

                <div className="semester-slider-track" ref={sliderRef}>
                  {semesterTabs.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={`semester-tab-card ${selectedSemesterKey === tab.key ? 'active' : ''}`}
                      onClick={() => setSelectedSemesterKey(tab.key)}
                    >
                      <div className="semester-tab-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <path d="M16 2v4M8 2v4M3 10h18" />
                        </svg>
                      </div>
                      <div>
                        <div className="semester-tab-title">{tab.title}</div>
                        <div className="semester-tab-sub">{tab.subtitle}</div>
                      </div>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="semester-slider-arrow"
                  onClick={() => scrollSemesters(1)}
                  aria-label="Scroll semesters right"
                >
                  ›
                </button>
              </div>
            )}

            {/* Selected Semester Detail Section */}
            {(() => {
              const activeTab = semesterTabs.find((t) => t.key === selectedSemesterKey) || semesterTabs[0];
              if (!activeTab) {
                return (
                  <div className="semester-section">
                    <p style={{ color: 'var(--text-muted)' }}>No semester results found yet.</p>
                  </div>
                );
              }

              if (activeTab.isCurrent) {
                return (
                  <div className="semester-section">
                    <div className="semester-section-header">
                      <div className="semester-section-title">Fall 2026/2027 (Current Semester — In Progress)</div>
                      <span className="semester-badge">{enrollments.length} Courses</span>
                    </div>
                    <table>
                      <thead>
                        <tr>
                          <th>Course Code</th>
                          <th>Course Title</th>
                          <th>7th Exam (/30)</th>
                          <th>12th Exam (/20)</th>
                          <th>Pre-Final (/10)</th>
                          <th>Final Exam (/40)</th>
                          <th>Final Grade</th>
                        </tr>
                      </thead>
                      <tbody>
                        {enrollments.map((enrollment) => (
                          <tr key={enrollment.id}>
                            <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{enrollment.courseCode}</td>
                            <td>{enrollment.courseTitle}</td>
                            <td>{enrollment.seventhWeekScore ?? '-'}</td>
                            <td>{enrollment.twelfthWeekScore ?? '-'}</td>
                            <td>{enrollment.prefinalScore ?? '-'}</td>
                            <td>{enrollment.finalExamScore ?? '-'}</td>
                            <td>
                              {enrollment.grade != null ? (
                                <span style={{ ...gradeBadgeStyle(enrollment.letterGrade), padding: '0.22rem 0.7rem', borderRadius: '999px', fontWeight: '700', fontSize: '0.88rem' }}>
                                  {enrollment.letterGrade ? `${enrollment.letterGrade} (${enrollment.grade})` : enrollment.grade}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)', fontWeight: '600' }}>In Progress</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              const sem = activeTab.sem;
              const totalCredits = sem.courses.reduce((sum, c) => sum + (c.creditHours || 0), 0);
              return (
                <div className="semester-section" key={sem.key}>
                  <div className="semester-section-header">
                    <div className="semester-section-title">{sem.title}</div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <span className="semester-badge">{sem.courses.length} Courses</span>
                      <span className="semester-badge">{totalCredits} Credits</span>
                    </div>
                  </div>

                  <table>
                    <thead>
                      <tr>
                        <th>Course Code</th>
                        <th>Course Title</th>
                        <th>7th Exam (/30)</th>
                        <th>12th Exam (/20)</th>
                        <th>Pre-Final (/10)</th>
                        <th>Final Exam (/40)</th>
                        <th>Final Grade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sem.courses.map((course) => (
                        <tr key={course.transcriptId}>
                          <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{course.courseCode}</td>
                          <td>
                            <div>{course.courseTitle}</div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                              {course.creditHours} cr · {course.status}
                            </div>
                          </td>
                          <td>{course.seventhWeekScore ?? '-'}</td>
                          <td>{course.twelfthWeekScore ?? '-'}</td>
                          <td>{course.prefinalScore ?? '-'}</td>
                          <td>{course.finalExamScore ?? '-'}</td>
                          <td>
                            <span
                              style={{
                                ...gradeBadgeStyle(course.grade),
                                padding: '0.22rem 0.7rem',
                                borderRadius: '999px',
                                fontWeight: '700',
                                fontSize: '0.88rem'
                              }}
                            >
                              {course.grade}{course.totalScore != null ? ` (${course.totalScore})` : ''}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {/* Academic Status (Below Table) */}
            <div className="semester-section" style={{ background: 'var(--primary-light)', borderColor: 'var(--primary)' }}>
              <div className="semester-section-header" style={{ borderBottomColor: 'rgba(27, 54, 93, 0.15)' }}>
                <div className="semester-section-title">Academic Status</div>
                <span className="semester-badge" style={{ background: 'var(--primary)', color: '#fff' }}>
                  {student.standingStatus}
                </span>
              </div>

              <div className="status-metrics-grid">
                <div className="status-metric-box">
                  <div className="status-metric-label">Cumulative GPA</div>
                  <div className="status-metric-value">
                    {student.gpa != null ? student.gpa.toFixed(1) : 'N/A'} <span style={{ fontSize: '0.95rem', color: 'var(--text-muted)' }}>/ 4.0</span>
                  </div>
                </div>
                <div className="status-metric-box">
                  <div className="status-metric-label">Credits Completed</div>
                  <div className="status-metric-value">
                    {student.totalCreditsCompleted} <span style={{ fontSize: '0.95rem', color: 'var(--text-muted)' }}>/ 180</span>
                  </div>
                </div>
                <div className="status-metric-box">
                  <div className="status-metric-label">Semester Level</div>
                  <div className="status-metric-value">Semester {student.currentSemesterLevel}</div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{student.enrollmentPhase}</div>
                </div>
                <div className="status-metric-box">
                  <div className="status-metric-label">Current Courses</div>
                  <div className="status-metric-value">{enrollments.length}</div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Fall 2026/2027</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3. STUDENT SCHEDULE SERVICE */}
        {activeService === 'schedule' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '0.4rem', fontSize: '1.85rem' }}>
              Student Schedule
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
              Weekly timetable for Fall 2026/2027 ({schedule.length} scheduled sessions)
            </p>

            {scheduleByDay.length === 0 ? (
              <div className="semester-section">
                <p style={{ color: 'var(--text-muted)' }}>No scheduled classes found for this semester.</p>
              </div>
            ) : (
              <>
                <div className="schedule-days-grid">
                  {scheduleByDay.map((group) => (
                    <div className="schedule-day-card" key={group.day}>
                      <div className="schedule-day-title">{group.day}</div>
                      {group.sessions.map((s, idx) => (
                        <div key={idx} className={`schedule-slot ${s.sessionType !== 'Lecture' ? 'lab' : ''}`}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                            <strong style={{ color: 'var(--primary)' }}>{s.courseCode}</strong>
                            <span className="semester-badge" style={{ fontSize: '0.75rem', padding: '0.15rem 0.55rem' }}>
                              {s.sessionType}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.92rem', fontWeight: '600', marginBottom: '0.25rem' }}>{s.courseTitle}</div>
                          <div style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                            {s.startTime} – {s.endTime} · {s.building}, {s.roomNumber}
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                            {s.instructorName}
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>

                <div className="semester-section">
                  <div className="semester-section-header">
                    <div className="semester-section-title">Full Weekly Timetable</div>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Day</th>
                        <th>Time</th>
                        <th>Course</th>
                        <th>Type</th>
                        <th>Location</th>
                        <th>Instructor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {schedule.map((s, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: '600' }}>{s.dayOfWeek}</td>
                          <td>{s.startTime} – {s.endTime}</td>
                          <td>
                            <strong style={{ color: 'var(--primary)' }}>{s.courseCode}</strong> — {s.courseTitle}
                          </td>
                          <td>{s.sessionType}</td>
                          <td>{s.building}, {s.roomNumber}</td>
                          <td>{s.instructorName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* 4. GPA CALCULATOR SERVICE */}
        {activeService === 'gpa' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '0.4rem', fontSize: '1.85rem' }}>
              GPA Calculator
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
              Select expected grades for your enrolled Fall 2026/2027 courses to calculate your simulated Term GPA and Projected Cumulative GPA.
            </p>

            <div className="semester-section" style={{ background: 'var(--primary-light)', borderColor: 'var(--primary)' }}>
              <div className="status-metrics-grid" style={{ marginTop: 0 }}>
                <div className="status-metric-box">
                  <div className="status-metric-label">Current GPA</div>
                  <div className="status-metric-value">{student.gpa != null ? student.gpa.toFixed(2) : '0.00'}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{student.totalCreditsCompleted} completed cr</div>
                </div>
                <div className="status-metric-box">
                  <div className="status-metric-label">Simulated Term GPA</div>
                  <div className="status-metric-value">{gpaCalc.termGpa.toFixed(2)}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{gpaCalc.termCredits} term cr</div>
                </div>
                <div className="status-metric-box">
                  <div className="status-metric-label">Projected Cumulative GPA</div>
                  <div className="status-metric-value" style={{ color: 'var(--secondary-hover)' }}>
                    {gpaCalc.projectedGpa.toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{gpaCalc.totalCredits} total cr</div>
                </div>
                <div className="status-metric-box">
                  <div className="status-metric-label">Projected Standing</div>
                  <div className="status-metric-value" style={{ fontSize: '1.2rem' }}>{gpaCalc.projectedStanding}</div>
                </div>
              </div>
            </div>

            <div className="semester-section">
              <div className="semester-section-header">
                <div className="semester-section-title">Enrolled Courses (Fall 2026/2027)</div>
                <span className="semester-badge">{gpaRows.length} Courses</span>
              </div>

              {gpaRows.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>You have no enrolled courses for this term.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Course Code</th>
                      <th>Course Title</th>
                      <th style={{ width: '140px' }}>Credit Hours</th>
                      <th style={{ width: '180px' }}>Expected Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gpaRows.map((row) => (
                      <tr key={row.id}>
                        <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{row.code}</td>
                        <td>{row.title}</td>
                        <td>{row.credits}</td>
                        <td>
                          <select
                            className="form-control"
                            value={row.grade}
                            onChange={(e) => updateGpaGrade(row.id, e.target.value)}
                            style={{ padding: '0.5rem 0.75rem' }}
                          >
                            {Object.keys(GRADE_POINTS).map((g) => (
                              <option key={g} value={g}>
                                {g} ({GRADE_POINTS[g].toFixed(2)})
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* 5. GUIDANCE TRANSCRIPT SERVICE */}
        {activeService === 'guidance' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '0.4rem', fontSize: '1.85rem' }}>
              Guidance Transcript
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
              Complete 10-semester Computer Engineering degree roadmap (180 credit hours required to graduate).
            </p>

            <div className="semester-section" style={{ background: 'var(--primary-light)', borderColor: 'var(--primary)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <strong style={{ color: 'var(--primary)', fontSize: '1.05rem' }}>
                  Graduation Progress: {student.totalCreditsCompleted} / 180 Credits ({progressPct}%)
                </strong>
                <span className="semester-badge" style={{ background: 'var(--primary)', color: '#fff' }}>
                  {Math.max(0, 180 - (student.totalCreditsCompleted || 0))} Credits Remaining
                </span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>

            {guidanceTerms.map((group) => {
              const passedCount = group.courses.filter((c) => c.status === 'Passed').length;
              return (
                <div className="semester-section" key={group.termKey}>
                  <div className="semester-section-header">
                    <div className="semester-section-title">{group.title}</div>
                    <span className="semester-badge">
                      {passedCount} / {group.courses.length} Completed
                    </span>
                  </div>

                  <table>
                    <thead>
                      <tr>
                        <th>Course Code</th>
                        <th>Course Title</th>
                        <th>Credits</th>
                        <th>Type</th>
                        <th>Status</th>
                        <th>Grade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.courses.map((c) => (
                        <tr key={c.code}>
                          <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{c.code}</td>
                          <td>{c.title}</td>
                          <td>{c.creditHours}</td>
                          <td>{c.courseType}</td>
                          <td>
                            <span
                              style={{
                                padding: '0.2rem 0.65rem',
                                borderRadius: '999px',
                                fontSize: '0.82rem',
                                fontWeight: '700',
                                background:
                                  c.status === 'Passed'
                                    ? '#d1fae5'
                                    : c.status === 'In Progress'
                                    ? '#dbeafe'
                                    : c.status === 'Failed'
                                    ? '#fee2e2'
                                    : '#edf2f7',
                                color:
                                  c.status === 'Passed'
                                    ? '#065f46'
                                    : c.status === 'In Progress'
                                    ? '#1e40af'
                                    : c.status === 'Failed'
                                    ? '#991b1b'
                                    : '#4a5568'
                              }}
                            >
                              {c.status}
                            </span>
                          </td>
                          <td>
                            {c.grade ? (
                              <span
                                style={{
                                  ...gradeBadgeStyle(c.grade),
                                  padding: '0.2rem 0.65rem',
                                  borderRadius: '999px',
                                  fontWeight: '700',
                                  fontSize: '0.85rem'
                                }}
                              >
                                {c.grade}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        )}

        {/* 6. COURSE ROADMAP & PREREQUISITES SERVICE */}
        {activeService === 'roadmap' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '0.4rem', fontSize: '1.85rem' }}>
              Course Roadmap & Prerequisites
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
              See which subjects belong to each semester and click any course to highlight what it requires and what next courses it opens.
            </p>

            {/* Filter & Search Bar */}
            <div className="roadmap-controls">
              <div className="roadmap-filter-group">
                {[
                  { id: 'all', label: 'All Courses' },
                  { id: 'available', label: 'Available Next' },
                  { id: 'locked', label: 'Locked (Missing Prereq)' },
                  { id: 'inprogress', label: 'In Progress' },
                  { id: 'passed', label: 'Passed' }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`roadmap-filter-btn ${roadmapFilter === f.id ? 'active' : ''}`}
                    onClick={() => setRoadmapFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="search-input"
                style={{ maxWidth: '280px' }}
                placeholder="Search course code or title..."
                value={roadmapSearch}
                onChange={(e) => setRoadmapSearch(e.target.value)}
              />
            </div>

            {/* Selected Course Chain Inspector */}
            {selectedRoadmapCode && roadmapData.enrichedByCode.has(selectedRoadmapCode) && (() => {
              const sel = roadmapData.enrichedByCode.get(selectedRoadmapCode);
              const downstreamList = Array.from(roadmapData.selectedUnlockChain);
              const upstreamList = Array.from(roadmapData.selectedPrereqChain);
              return (
                <div className="roadmap-inspector">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '0.75rem' }}>
                    <div>
                      <div style={{ fontSize: '1.2rem', fontWeight: '800', color: 'var(--primary)' }}>
                        {sel.code} — {sel.title}
                      </div>
                      <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                        Recommended: {isNaN(parseInt(sel.recommendedTerm, 10)) ? sel.recommendedTerm : `Semester ${sel.recommendedTerm}`} · {sel.creditHours} Credits · {sel.courseType}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      style={{ background: '#e2e8f0', color: '#4a5568', padding: '0.35rem 0.85rem' }}
                      onClick={() => setSelectedRoadmapCode(null)}
                    >
                      Clear Selection
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                    <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '10px', padding: '0.85rem' }}>
                      <div style={{ fontWeight: '700', color: '#92400e', fontSize: '0.88rem', marginBottom: '0.45rem' }}>
                        Prerequisites Required Before ({upstreamList.length})
                      </div>
                      {sel.prereqs.length === 0 ? (
                        <div style={{ fontSize: '0.84rem', color: '#78350f' }}>No prerequisites — can be taken directly!</div>
                      ) : (
                        <div className="roadmap-pill-row">
                          {sel.prereqs.map((code) => {
                            const met = roadmapData.passedCodes.has(code);
                            const info = roadmapData.courseByCode.get(code);
                            return (
                              <button
                                key={code}
                                type="button"
                                className="roadmap-chip"
                                style={{
                                  background: met ? '#d1fae5' : '#fee2e2',
                                  color: met ? '#065f46' : '#991b1b'
                                }}
                                onClick={() => setSelectedRoadmapCode(code)}
                                title={info?.title || code}
                              >
                                {met ? '✓ ' : '✗ '}{code}{info ? ` (${info.title})` : ''}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div style={{ background: '#ecfdf5', border: '1px solid #6ee7b7', borderRadius: '10px', padding: '0.85rem' }}>
                      <div style={{ fontWeight: '700', color: '#065f46', fontSize: '0.88rem', marginBottom: '0.45rem' }}>
                        Opens Next (Direct: {sel.unlocks.length} · Full Chain: {downstreamList.length})
                      </div>
                      {sel.unlocks.length === 0 ? (
                        <div style={{ fontSize: '0.84rem', color: '#065f46' }}>Final/leaf course — does not lock any later course.</div>
                      ) : (
                        <div className="roadmap-pill-row">
                          {sel.unlocks.map((code) => {
                            const info = roadmapData.courseByCode.get(code);
                            return (
                              <button
                                key={code}
                                type="button"
                                className="roadmap-chip"
                                style={{ background: '#d1fae5', color: '#065f46' }}
                                onClick={() => setSelectedRoadmapCode(code)}
                                title={info?.title || code}
                              >
                                → {code}{info ? ` (${info.title})` : ''}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Semester-by-Semester Course Grid */}
            {guidanceTerms.map((group) => {
              const q = roadmapSearch.trim().toLowerCase();
              const visibleCourses = group.courses
                .map((c) => roadmapData.enrichedByCode.get(c.code))
                .filter(Boolean)
                .filter((c) => {
                  if (roadmapFilter !== 'all' && c.state !== roadmapFilter) return false;
                  if (q && !c.code.toLowerCase().includes(q) && !c.title.toLowerCase().includes(q)) return false;
                  return true;
                });

              if (visibleCourses.length === 0) return null;

              const totalCr = visibleCourses.reduce((sum, c) => sum + (c.creditHours || 0), 0);
              const isElectiveGroup = isNaN(parseInt(group.termKey, 10));
              return (
                <div className="semester-section" key={`rm-${group.termKey}`}>
                  <div className="semester-section-header">
                    <div className="semester-section-title">{group.title}</div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {isElectiveGroup && (
                        <span
                          className="semester-badge"
                          style={{
                            background: roadmapData.electivesFulfilled ? '#d1fae5' : '#fef3c7',
                            color: roadmapData.electivesFulfilled ? '#065f46' : '#92400e'
                          }}
                        >
                          {roadmapData.electivesFulfilled
                            ? `Requirement Fulfilled (${roadmapData.electivesCompletedOrInProgress}/${roadmapData.requiredElectives})`
                            : `Electives Progress: ${roadmapData.electivesCompletedOrInProgress}/${roadmapData.requiredElectives}`}
                        </span>
                      )}
                      <span className="semester-badge">{visibleCourses.length} Courses</span>
                      <span className="semester-badge">{totalCr} Credits</span>
                    </div>
                  </div>

                  <div className="roadmap-courses-grid">
                    {visibleCourses.map((c) => {
                      const isSel = selectedRoadmapCode === c.code;
                      const isPrereqHL = roadmapData.selectedPrereqChain.has(c.code);
                      const isUnlockHL = roadmapData.selectedUnlockChain.has(c.code);

                      const stateBadge =
                        c.state === 'passed'
                          ? { label: 'Passed', bg: '#d1fae5', color: '#065f46' }
                          : c.state === 'inprogress'
                          ? { label: 'In Progress', bg: '#dbeafe', color: '#1e40af' }
                          : c.state === 'failed'
                          ? { label: 'Repeat Needed', bg: '#fee2e2', color: '#991b1b' }
                          : c.state === 'not_needed'
                          ? { label: 'Not Needed', bg: '#edf2f7', color: '#4a5568' }
                          : c.state === 'locked'
                          ? { label: 'Locked', bg: '#fef3c7', color: '#92400e' }
                          : { label: 'Available Next', bg: '#e0f2fe', color: '#0369a1' };

                      return (
                        <div
                          key={c.code}
                          role="button"
                          tabIndex={0}
                          className={`roadmap-course-card ${isSel ? 'selected' : ''} ${!isSel && isPrereqHL ? 'highlight-prereq' : ''} ${!isSel && isUnlockHL ? 'highlight-unlock' : ''}`}
                          onClick={() => setSelectedRoadmapCode(isSel ? null : c.code)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedRoadmapCode(isSel ? null : c.code);
                            }
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                            <strong style={{ color: 'var(--primary)', fontSize: '1rem' }}>
                              {c.code} <span style={{ fontWeight: '500', fontSize: '0.8rem', color: 'var(--text-muted)' }}>({c.creditHours} cr)</span>
                            </strong>
                            <span
                              style={{
                                background: stateBadge.bg,
                                color: stateBadge.color,
                                padding: '0.15rem 0.55rem',
                                borderRadius: '999px',
                                fontSize: '0.74rem',
                                fontWeight: '700'
                              }}
                            >
                              {stateBadge.label}
                            </span>
                          </div>

                          <div style={{ fontWeight: '600', fontSize: '0.92rem', color: 'var(--text-main)' }}>
                            {c.title}
                          </div>

                          <div className="roadmap-pill-row">
                            <span style={{ color: 'var(--text-muted)', fontWeight: '600' }}>Requires:</span>
                            {c.prereqs.length === 0 ? (
                              <span style={{ color: '#065f46' }}>None</span>
                            ) : (
                              c.prereqs.map((code) => {
                                const met = roadmapData.passedCodes.has(code);
                                return (
                                  <span
                                    key={code}
                                    className="roadmap-chip"
                                    style={{
                                      background: met ? '#d1fae5' : '#fee2e2',
                                      color: met ? '#065f46' : '#991b1b'
                                    }}
                                  >
                                    {code}
                                  </span>
                                );
                              })
                            )}
                          </div>

                          <div className="roadmap-pill-row">
                            <span style={{ color: 'var(--text-muted)', fontWeight: '600' }}>Opens:</span>
                            {c.unlocks.length === 0 ? (
                              <span style={{ color: 'var(--text-muted)' }}>None</span>
                            ) : (
                              c.unlocks.map((code) => (
                                <span
                                  key={code}
                                  className="roadmap-chip"
                                  style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}
                                >
                                  → {code}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* FLOATING PIXI CHATBOT (BOTTOM-RIGHT ICON + POPUP DRAWER) */}
      {chatOpen && (
        <div className="educhat-floating-panel">
          <div className="educhat-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <img src="/pixi.jpg" alt="Pixi" className="pixi-header-avatar" />
              <div>
                <div style={{ fontWeight: '700', fontSize: '1.05rem' }}>Pixi</div>
                <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>
                  Academic Advisor · {student.universityId}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              style={{
                background: 'rgba(255,255,255,0.16)',
                color: '#fff',
                border: 'none',
                borderRadius: '50%',
                width: '30px',
                height: '30px',
                cursor: 'pointer',
                fontWeight: '700',
                fontSize: '1rem'
              }}
              aria-label="Close Pixi"
            >
              ×
            </button>
          </div>

          <div className="educhat-messages">
            {messages.map((msg, idx) => (
              <div key={idx} className={`educhat-bubble ${msg.sender}`} style={{ whiteSpace: 'pre-wrap' }}>
                {msg.text}
              </div>
            ))}
          </div>

          <div className="educhat-chips">
            {[
              'What is my GPA?',
              'Credits left?',
              'My schedule',
              'Current marks',
              'My advisor'
            ].map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="educhat-chip"
                onClick={() => sendMessage(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>

          <form className="educhat-input-bar" onSubmit={handleChatSubmit}>
            <input
              type="text"
              className="form-control"
              placeholder="Ask Pixi..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              style={{ padding: '0.55rem 0.8rem', fontSize: '0.92rem' }}
            />
            <button type="submit" className="btn btn-primary" style={{ padding: '0.55rem 1.1rem' }} disabled={chatBusy}>
              {chatBusy ? '…' : 'Send'}
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        className="educhat-fab"
        onClick={() => setChatOpen((prev) => !prev)}
        aria-label="Open Pixi"
        title="Chat with Pixi"
      >
        <img src="/pixi.jpg" alt="Pixi" className="pixi-fab-img" />
      </button>
    </div>
  );
};

export default StudentDashboard;
