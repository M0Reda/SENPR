import { useState, useEffect, useMemo, useRef } from 'react';
import api from '../services/api';
import authService from '../services/authService';

const formatSemesterHeading = (termSeason, academicYear) => {
  const season = termSeason || 'Term';
  const year = (academicYear || '').replace('-', '/');
  return `${season} ${year}`.trim();
};

const formatAastTermCode = (seasonOrSemId, academicYear) => {
  const raw = `${seasonOrSemId || ''} ${academicYear || ''}`;
  let termNum = '';
  if (/fall|first/i.test(raw)) termNum = '1';
  else if (/spring|second/i.test(raw)) termNum = '2';
  else if (/summer|third/i.test(raw)) termNum = '3';
  const yearMatch = (academicYear || seasonOrSemId || '').match(/(20\d{2})/);
  if (!termNum || !yearMatch) return '';
  return `${termNum}/${yearMatch[1].slice(-2)}`;
};

const formatAastSummaryHeader = (seasonOrSemId, academicYear) => {
  const raw = `${seasonOrSemId || ''} ${academicYear || ''}`;
  let termNum = '';
  if (/fall|first/i.test(raw)) termNum = '1';
  else if (/spring|second/i.test(raw)) termNum = '2';
  else if (/summer|third/i.test(raw)) termNum = '3';
  const yearMatch = (academicYear || seasonOrSemId || '').match(/(20\d{2})/);
  if (!termNum || !yearMatch) return { termNum: '', year: '' };
  return { termNum, year: yearMatch[1] };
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

// AASTMT 4.0 scale (exact rational quality points per credit hour: 12/3 down to 3/3)
const GRADE_POINTS = {
  'A+': 12 / 3,
  'A': 11.5 / 3,
  'A-': 11 / 3,
  'B+': 10 / 3,
  'B': 9 / 3,
  'B-': 8 / 3,
  'C+': 7 / 3,
  'C': 6 / 3,
  'C-': 5 / 3,
  'D+': 4 / 3,
  'D': 3 / 3,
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
  // 'home' | 'results' | 'transcript' | 'schedule' | 'gpa' | 'guidance' | 'roadmap'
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

  // Official AAST "Core And Elective Course List" sheet data for Guidance Transcript PDF printing
  const officialGuidanceSheet = useMemo(() => {
    const prereqsByCode = new Map();
    for (const p of prerequisites) {
      if (!prereqsByCode.has(p.courseCode)) prereqsByCode.set(p.courseCode, []);
      prereqsByCode.get(p.courseCode).push(p.prereqCourseCode);
    }

    const latestTranscriptByCode = new Map();
    for (const t of transcript) {
      if (!latestTranscriptByCode.has(t.courseCode)) {
        latestTranscriptByCode.set(t.courseCode, t);
      }
    }

    const inProgressByCode = new Map();
    for (const e of enrollments) {
      inProgressByCode.set(e.courseCode, e);
    }

    const toPrintRow = (c) => {
      const reqs = prereqsByCode.get(c.code) || [];
      const preqText = reqs.length > 0 ? reqs.join(' & ') : 'None';
      const enr = inProgressByCode.get(c.code);
      const tr = latestTranscriptByCode.get(c.code);

      if (enr) {
        return {
          code: c.code,
          title: c.title,
          term: formatAastTermCode(enr.semesterId, '') || '1/26',
          preq: preqText,
          cr: c.creditHours,
          gr: 'U',
          shaded: false,
          takenRank: 0
        };
      }
      if (tr) {
        return {
          code: c.code,
          title: c.title,
          term: formatAastTermCode(tr.termSeason || tr.semesterTaken, tr.academicYear),
          preq: preqText,
          cr: c.creditHours,
          gr: tr.grade || '--',
          shaded: false,
          takenRank: 0
        };
      }
      return {
        code: c.code,
        title: c.title,
        term: '',
        preq: preqText,
        cr: c.creditHours,
        gr: '--',
        shaded: c.courseType === 'Elective',
        takenRank: 1
      };
    };

    const byTerm = new Map();
    for (let i = 1; i <= 10; i++) byTerm.set(String(i), []);
    const electives = [];

    for (const c of allCourses) {
      const key = String(c.recommendedTerm || 'Elective');
      const row = toPrintRow(c);
      if (byTerm.has(key)) {
        byTerm.get(key).push(row);
      } else {
        electives.push(row);
      }
    }

    electives.sort((a, b) => a.takenRank - b.takenRank || a.code.localeCompare(b.code));
    const mid = Math.ceil(electives.length / 2);
    const electivesLeft = electives.slice(0, mid);
    const electivesRight = electives.slice(mid);

    const pairs = [
      { leftTitle: 'SEMESTER ( 1 )', rightTitle: 'SEMESTER ( 2 )', left: byTerm.get('1') || [], right: byTerm.get('2') || [] },
      { leftTitle: 'SEMESTER ( 3 )', rightTitle: 'SEMESTER ( 4 )', left: byTerm.get('3') || [], right: byTerm.get('4') || [] },
      { leftTitle: 'SEMESTER ( 5 )', rightTitle: 'SEMESTER ( 6 )', left: byTerm.get('5') || [], right: byTerm.get('6') || [] },
      { leftTitle: 'SEMESTER ( 7 )', rightTitle: 'SEMESTER ( 8 )', left: byTerm.get('7') || [], right: byTerm.get('8') || [] },
      { leftTitle: 'SEMESTER ( 9 )', rightTitle: 'SEMESTER ( 10 )', left: byTerm.get('9') || [], right: byTerm.get('10') || [] }
    ];

    // Chronological cumulative Credits & GPA strip (most recent first, up to 9 columns like AAST sheet)
    const chronoSemesters = [...semesterGroups].sort((a, b) => a.termOrder - b.termOrder);
    const bestAttemptByCode = new Map();
    const historyCols = [];

    for (const sem of chronoSemesters) {
      for (const c of sem.courses) {
        bestAttemptByCode.set(c.courseCode, c);
      }
      let earnedCr = 0;
      let gpaCr = 0;
      let gpaPts = 0;
      for (const attempt of bestAttemptByCode.values()) {
        const cr = Number(attempt.creditHours) || 0;
        const g = attempt.grade;
        if (attempt.status === 'Passed' || (g && g !== 'F' && g !== 'W' && g !== 'U')) {
          earnedCr += cr;
        }
        if (g && Object.prototype.hasOwnProperty.call(GRADE_POINTS, g) && cr > 0) {
          gpaCr += cr;
          gpaPts += cr * GRADE_POINTS[g];
        }
      }
      const hdr = formatAastSummaryHeader(sem.termSeason, sem.academicYear);
      historyCols.push({
        termNum: hdr.termNum,
        year: hdr.year,
        credits: earnedCr.toFixed(1),
        gpa: gpaCr > 0 ? (gpaPts / gpaCr).toFixed(1) : '0.0'
      });
    }

    if (enrollments.length > 0) {
      const hdr = formatAastSummaryHeader(enrollments[0].semesterId, '') || { termNum: '1', year: '2026' };
      historyCols.push({
        termNum: hdr.termNum || '1',
        year: hdr.year || '2026',
        credits: Number(student?.totalCreditsCompleted || 0).toFixed(1),
        gpa: student?.gpa != null ? Number(student.gpa).toFixed(1) : (historyCols[historyCols.length - 1]?.gpa || '0.0')
      });
    }

    const recentSummary = historyCols.reverse().slice(0, 9);
    while (recentSummary.length < 9) {
      recentSummary.push({ termNum: '', year: '', credits: '', gpa: '' });
    }

    return { pairs, electivesLeft, electivesRight, recentSummary };
  }, [allCourses, prerequisites, transcript, enrollments, semesterGroups, student]);

  const handlePrintGuidanceTranscript = () => {
    const prevTitle = document.title;
    const regNo = student?.universityId || student?.id || authService.getUser()?.id || 'Student';
    document.title = `Guidance_Transcript_${regNo}`;
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  };

  // Official AAST "UNOFFICIAL TRANSCRIPT" data (chronological semester-by-semester record + cumulative totals)
  const unofficialTranscriptData = useMemo(() => {
    const creditsByCode = new Map(allCourses.map((c) => [c.code, Number(c.creditHours) || 0]));
    const semMap = new Map();

    for (const row of transcript) {
      const label = row.semesterTaken || `${row.termSeason} / ${row.academicYear}`;
      if (!semMap.has(label)) {
        semMap.set(label, {
          label,
          termOrder: row.termOrder || 0,
          rawCourses: []
        });
      }
      semMap.get(label).rawCourses.push(row);
    }

    const chrono = Array.from(semMap.values()).sort((a, b) => a.termOrder - b.termOrder);
    const effectiveByCode = new Map();
    const blocks = [];

    let lastCum = { crAtt: 0, pts: 0, crAch: 0, gpa: student?.gpa ?? 0 };

    for (const sem of chrono) {
      const rows = sem.rawCourses.map((r) => {
        const cr = Number(r.creditHours ?? creditsByCode.get(r.courseCode) ?? 0);
        const gr = r.grade || '--';
        const isGraded = Object.prototype.hasOwnProperty.call(GRADE_POINTS, gr);
        const pts = isGraded ? cr * GRADE_POINTS[gr] : 0;
        const ach = gr === 'F' || gr === 'U' || gr === 'W' || gr === 'I' ? 0 : cr;

        effectiveByCode.set(r.courseCode, { crAtt: cr, gr, pts, crAch: ach, isGraded });

        return {
          code: r.courseCode,
          title: r.courseTitle,
          crAtt: cr.toFixed(1),
          gr,
          pts: pts.toFixed(1),
          crAch: ach.toFixed(1)
        };
      });

      let cumCrAtt = 0;
      let cumPts = 0;
      let cumCrAch = 0;
      let gpaDenom = 0;
      for (const eff of effectiveByCode.values()) {
        cumCrAtt += eff.crAtt;
        cumPts += eff.pts;
        cumCrAch += eff.crAch;
        if (eff.isGraded) gpaDenom += eff.crAtt;
      }
      const cumGpa = gpaDenom > 0 ? cumPts / gpaDenom : 0;
      lastCum = { crAtt: cumCrAtt, pts: cumPts, crAch: cumCrAch, gpa: cumGpa };

      blocks.push({
        heading: sem.label,
        rows,
        summary: {
          crAtt: cumCrAtt.toFixed(1),
          pts: cumPts.toFixed(1),
          crAch: cumCrAch.toFixed(1),
          gpa: cumGpa.toFixed(1)
        }
      });
    }

    if (enrollments.length > 0) {
      const curHeading = enrollments[0].semesterId || 'First Semester / 2026-2027';
      const curRows = enrollments.map((e) => {
        const cr = Number(creditsByCode.get(e.courseCode) ?? 3);
        return {
          code: e.courseCode,
          title: e.courseTitle,
          crAtt: cr.toFixed(1),
          gr: 'U',
          pts: '0.0',
          crAch: '0.0'
        };
      });
      blocks.push({
        heading: curHeading,
        rows: curRows,
        summary: {
          crAtt: lastCum.crAtt.toFixed(1),
          pts: lastCum.pts.toFixed(1),
          crAch: lastCum.crAch.toFixed(1),
          gpa: (student?.gpa ?? lastCum.gpa).toFixed(1)
        }
      });
    }

    const pairs = [];
    for (let i = 0; i < blocks.length; i += 2) {
      pairs.push({
        left: blocks[i],
        right: blocks[i + 1] || null
      });
    }

    const overallGpa = student?.gpa != null ? Number(student.gpa) : lastCum.gpa;
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

    return {
      pairs,
      overallGpa: overallGpa.toFixed(2),
      dateStr
    };
  }, [allCourses, transcript, enrollments, student]);

  const handlePrintUnofficialTranscript = () => {
    const prevTitle = document.title;
    const regNo = student?.universityId || student?.id || authService.getUser()?.id || 'Student';
    document.title = `Unofficial_Transcript_${regNo}`;
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  };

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
          className={`portal-sidebar-btn ${activeService === 'transcript' ? 'active' : ''}`}
          onClick={() => setActiveService('transcript')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="8" y1="13" x2="16" y2="13" />
            <line x1="8" y1="17" x2="16" y2="17" />
          </svg>
          <span>Unofficial Transcript</span>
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
                onClick={() => setActiveService('transcript')}
              >
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="8" y1="13" x2="16" y2="13" />
                    <line x1="8" y1="17" x2="16" y2="17" />
                  </svg>
                </div>
                <h2>Unofficial Transcript</h2>
                <p>View and print your semester-by-semester academic record, grades, points, and cumulative GPA.</p>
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
                <p>Check your weekly Fall 2026/2027 lecture and lab timetable, rooms, and professors.</p>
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

        {/* 2b. UNOFFICIAL TRANSCRIPT SERVICE */}
        {activeService === 'transcript' && (
          <div>
            <div className="page-toolbar no-print" style={{ marginBottom: '0.5rem' }}>
              <div>
                <h2 style={{ color: 'var(--primary)', margin: 0, fontSize: '1.85rem' }}>
                  Unofficial Transcript
                </h2>
                <p style={{ color: 'var(--text-muted)', margin: '0.3rem 0 0' }}>
                  Complete semester-by-semester record of every course taken, grades, quality points, and cumulative GPA.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handlePrintUnofficialTranscript}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9V2h12v7" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" />
                </svg>
                <span>Print / Save as PDF</span>
              </button>
            </div>

            <div className="unofficial-tr-sheet">
              <div className="ut-doc-header">
                <div className="ut-doc-title-wrap">
                  <div className="ut-academy-name">
                    ARAB ACADEMY FOR SCIENCE &amp; TECHNOLOGY &amp; MARITIME TRANSPORT
                  </div>
                  <div className="ut-doc-subtitle">UNOFFICIAL TRANSCRIPT</div>
                </div>
                <img src="/logo.png" alt="Academy Crest" className="ut-crest-logo" />
              </div>

              <div className="ut-student-meta">
                <div className="ut-meta-grid">
                  <div className="ut-meta-row">
                    <span className="ut-meta-label">Reg. No.</span>
                    <span>: <strong>{student.universityId || student.id}</strong></span>
                  </div>
                  <div className="ut-meta-row">
                    <span className="ut-meta-label">Name</span>
                    <span>: <strong>{student.fullName}</strong></span>
                  </div>
                  <div className="ut-meta-row">
                    <span className="ut-meta-label">Department</span>
                    <span>: {student.major || 'Computer Engineering'} ,Cairo</span>
                  </div>
                  <div className="ut-meta-row">
                    <span className="ut-meta-label">Academic Advisor</span>
                    <span>: {student.advisorName || 'N/A'}</span>
                  </div>
                  <div className="ut-meta-row">
                    <span className="ut-meta-label">Standing</span>
                    <span>: {student.standingStatus} (Semester {student.currentSemesterLevel})</span>
                  </div>
                  <div className="ut-meta-row">
                    <span className="ut-meta-label">Credits Achieved</span>
                    <span>: {student.totalCreditsCompleted} / 180</span>
                  </div>
                </div>
                <div className="ut-overall-gpa">G.P.A : {unofficialTranscriptData.overallGpa}</div>
              </div>

              <table className="ut-main-table">
                <colgroup>
                  <col style={{ width: '6%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '4.6%' }} />
                  <col style={{ width: '3.8%' }} />
                  <col style={{ width: '4.8%' }} />
                  <col style={{ width: '4.8%' }} />
                  <col style={{ width: '5%' }} />
                  <col style={{ width: '6%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '4.6%' }} />
                  <col style={{ width: '3.8%' }} />
                  <col style={{ width: '4.8%' }} />
                  <col style={{ width: '4.8%' }} />
                  <col style={{ width: '5%' }} />
                </colgroup>
                <thead>
                  <tr className="ut-thead-row">
                    <th>COURSE<br />NO.</th>
                    <th>COURSE TITLE</th>
                    <th>CR.<br />ATT.</th>
                    <th>GR.</th>
                    <th>PTS.</th>
                    <th>CR.<br />ACH.</th>
                    <th className="ut-mid-divider">GPA.</th>
                    <th>COURSE<br />NO.</th>
                    <th>COURSE TITLE</th>
                    <th>CR.<br />ATT.</th>
                    <th>GR.</th>
                    <th>PTS.</th>
                    <th>CR.<br />ACH.</th>
                    <th>GPA.</th>
                  </tr>
                </thead>

                {unofficialTranscriptData.pairs.length === 0 ? (
                  <tbody>
                    <tr>
                      <td colSpan={14} style={{ textAlign: 'center', padding: '1.25rem' }}>
                        No semester records found yet.
                      </td>
                    </tr>
                  </tbody>
                ) : (
                  unofficialTranscriptData.pairs.map((pair, pIdx) => {
                    const left = pair.left;
                    const right = pair.right;
                    const maxRows = Math.max(left.rows.length, right ? right.rows.length : 0, 1);

                    return (
                      <tbody key={`ut-pair-${pIdx}`} className="ut-pair-tbody">
                        {/* Semester Heading Row inside Course Title column */}
                        <tr className="ut-sem-title-row">
                          <td className="ut-cell-code" />
                          <td className="ut-sem-heading">{left.heading}</td>
                          <td />
                          <td />
                          <td />
                          <td />
                          <td className="ut-mid-divider" />
                          <td className="ut-cell-code" />
                          <td className="ut-sem-heading">{right ? right.heading : ''}</td>
                          <td />
                          <td />
                          <td />
                          <td />
                          <td />
                        </tr>

                        {/* Course Rows */}
                        {Array.from({ length: maxRows }, (_, rIdx) => {
                          const lc = left.rows[rIdx];
                          const rc = right ? right.rows[rIdx] : null;
                          return (
                            <tr key={`ut-r-${pIdx}-${rIdx}`} className="ut-course-row">
                              <td className="ut-cell-code">{lc ? lc.code : ''}</td>
                              <td className="ut-cell-title">{lc ? lc.title : ''}</td>
                              <td className="ut-cell-num">{lc ? lc.crAtt : ''}</td>
                              <td className="ut-cell-gr">{lc ? lc.gr : ''}</td>
                              <td className="ut-cell-num">{lc ? lc.pts : ''}</td>
                              <td className="ut-cell-num">{lc ? lc.crAch : ''}</td>
                              <td className="ut-cell-num ut-mid-divider" />
                              <td className="ut-cell-code">{rc ? rc.code : ''}</td>
                              <td className="ut-cell-title">{rc ? rc.title : ''}</td>
                              <td className="ut-cell-num">{rc ? rc.crAtt : ''}</td>
                              <td className="ut-cell-gr">{rc ? rc.gr : ''}</td>
                              <td className="ut-cell-num">{rc ? rc.pts : ''}</td>
                              <td className="ut-cell-num">{rc ? rc.crAch : ''}</td>
                              <td className="ut-cell-num" />
                            </tr>
                          );
                        })}

                        {/* Semester Cumulative Summary Row */}
                        <tr className="ut-summary-row">
                          <td className="ut-sum-blank" />
                          <td className="ut-sum-blank" />
                          <td className="ut-sum-box">{left.summary.crAtt}</td>
                          <td className="ut-sum-shaded" />
                          <td className="ut-sum-box">{left.summary.pts}</td>
                          <td className="ut-sum-box">{left.summary.crAch}</td>
                          <td className="ut-sum-box ut-sum-shaded ut-mid-divider">{left.summary.gpa}</td>
                          <td className="ut-sum-blank" />
                          <td className="ut-sum-blank" />
                          <td className="ut-sum-box">{right ? right.summary.crAtt : ''}</td>
                          <td className={right ? 'ut-sum-shaded' : 'ut-sum-box'} />
                          <td className="ut-sum-box">{right ? right.summary.pts : ''}</td>
                          <td className="ut-sum-box">{right ? right.summary.crAch : ''}</td>
                          <td className={`ut-sum-box ${right ? 'ut-sum-shaded' : ''} ut-right-edge`}>
                            {right ? right.summary.gpa : ''}
                          </td>
                        </tr>
                      </tbody>
                    );
                  })
                )}
              </table>

              {/* Official AAST Grading System & GPA System Footer */}
              <div className="ut-footer">
                <div className="ut-footer-top">
                  <span><strong>Date:</strong> {unofficialTranscriptData.dateStr}</span>
                  <span className="ut-registrar-label">REGISTRAR</span>
                </div>

                <div className="ut-legend-wrap">
                  <div className="ut-grading-legend">
                    <div className="ut-legend-title">GRADING SYSTEM:</div>
                    <div className="ut-grading-grid">
                      <span><strong>A+</strong> &nbsp;12/3</span>
                      <span><strong>B+</strong> &nbsp;10/3</span>
                      <span><strong>C+</strong> &nbsp;7/3</span>
                      <span><strong>D+</strong> &nbsp;4/3</span>
                      <span><strong>A</strong> &nbsp;&nbsp;11.5/3</span>
                      <span><strong>B</strong> &nbsp;&nbsp;9/3</span>
                      <span><strong>C</strong> &nbsp;&nbsp;6/3</span>
                      <span><strong>D</strong> &nbsp;&nbsp;3/3</span>
                      <span><strong>A-</strong> &nbsp;11/3</span>
                      <span><strong>B-</strong> &nbsp;8/3</span>
                      <span><strong>C-</strong> &nbsp;5/3</span>
                      <span><strong>F</strong> &nbsp;&nbsp;0.00</span>
                      <span><strong>U</strong> &nbsp;&nbsp;UNGRADED</span>
                      <span><strong>P</strong> &nbsp;&nbsp;PASS</span>
                      <span><strong>W</strong> &nbsp;&nbsp;WITHDRAW</span>
                      <span><strong>I</strong> &nbsp;&nbsp;INCOMPLETE</span>
                    </div>
                  </div>

                  <div className="ut-gpa-legend">
                    <div className="ut-legend-title">G.P.A SYSTEM:</div>
                    <div className="ut-gpa-grid">
                      <span>Excellent</span><span>3.70</span><span>TILL</span><span>4.00</span>
                      <span>Very Good</span><span>3.30</span><span>LESS THAN</span><span>3.70</span>
                      <span>Good</span><span>2.70</span><span>LESS THAN</span><span>3.30</span>
                      <span>Pass</span><span>2.00</span><span>LESS THAN</span><span>2.70</span>
                      <span>Fail</span><span></span><span>LESS THAN</span><span>2.00</span>
                    </div>
                  </div>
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
                        <th>Professor</th>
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
            {/* Screen Portal View */}
            <div className="screen-only">
              <div className="page-toolbar" style={{ marginBottom: '0.4rem' }}>
                <h2 style={{ color: 'var(--primary)', margin: 0, fontSize: '1.85rem' }}>
                  Guidance Transcript
                </h2>
                <button
                  type="button"
                  className="btn btn-primary no-print"
                  onClick={handlePrintGuidanceTranscript}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M6 9V2h12v7" />
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                    <rect x="6" y="14" width="12" height="8" />
                  </svg>
                  <span>Print / Save as PDF</span>
                </button>
              </div>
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

            {/* Dedicated Official AAST Guidance Transcript Sheet (Print / Save as PDF ONLY) */}
            <div className="print-only official-gt-doc">
              <div className="official-gt-title-box">
                <div>College Of Engineering &amp; Technology</div>
                <div>{student.major || 'Computer Engineering'} ,Cairo</div>
                <div>Core And Elective Course List</div>
              </div>

              <div className="official-gt-meta">
                <div><strong>Reg. No.:</strong> {student.universityId || student.id}</div>
                <div><strong>Student Name:</strong> {student.fullName}</div>
                <div><strong>Academic Advisor:</strong> {student.advisorName || 'N/A'}</div>
                <div><strong>Semester Level:</strong> {student.currentSemesterLevel}</div>
              </div>

              <table className="official-gt-table">
                <colgroup>
                  <col style={{ width: '6.5%' }} />
                  <col style={{ width: '21.5%' }} />
                  <col style={{ width: '4.5%' }} />
                  <col style={{ width: '10.5%' }} />
                  <col style={{ width: '3.5%' }} />
                  <col style={{ width: '3.5%' }} />
                  <col style={{ width: '6.5%' }} />
                  <col style={{ width: '21.5%' }} />
                  <col style={{ width: '4.5%' }} />
                  <col style={{ width: '10.5%' }} />
                  <col style={{ width: '3.5%' }} />
                  <col style={{ width: '3.5%' }} />
                </colgroup>
                <tbody>
                  {officialGuidanceSheet.pairs.map((pair) => {
                    const rowCount = Math.max(pair.left.length, pair.right.length, 1);
                    return [
                      <tr key={`hdr-${pair.leftTitle}`} className="official-gt-sem-row">
                        <th colSpan={6} className="official-gt-half-left">{pair.leftTitle}</th>
                        <th colSpan={6}>{pair.rightTitle}</th>
                      </tr>,
                      <tr key={`sub-${pair.leftTitle}`} className="official-gt-col-row">
                        <th>Code</th>
                        <th>Course Title</th>
                        <th>Term</th>
                        <th>Preq.Code</th>
                        <th>Cr.</th>
                        <th className="official-gt-half-left">Gr.</th>
                        <th>Code</th>
                        <th>Course Title</th>
                        <th>Term</th>
                        <th>Preq.Code</th>
                        <th>Cr.</th>
                        <th>Gr.</th>
                      </tr>,
                      ...Array.from({ length: rowCount }, (_, idx) => {
                        const l = pair.left[idx];
                        const r = pair.right[idx];
                        return (
                          <tr key={`row-${pair.leftTitle}-${idx}`}>
                            <td className={l?.shaded ? 'gt-shaded' : ''}>{l ? l.code : ''}</td>
                            <td className={`gt-title ${l?.shaded ? 'gt-shaded' : ''}`}>{l ? l.title : ''}</td>
                            <td className="gt-center">{l ? l.term : ''}</td>
                            <td className="gt-center">{l ? l.preq : ''}</td>
                            <td className="gt-center">{l ? l.cr : ''}</td>
                            <td className="gt-center gt-grade official-gt-half-left">{l ? l.gr : '--'}</td>
                            <td className={r?.shaded ? 'gt-shaded' : ''}>{r ? r.code : ''}</td>
                            <td className={`gt-title ${r?.shaded ? 'gt-shaded' : ''}`}>{r ? r.title : ''}</td>
                            <td className="gt-center">{r ? r.term : ''}</td>
                            <td className="gt-center">{r ? r.preq : ''}</td>
                            <td className="gt-center">{r ? r.cr : ''}</td>
                            <td className="gt-center gt-grade">{r ? r.gr : '--'}</td>
                          </tr>
                        );
                      })
                    ];
                  })}

                  {(officialGuidanceSheet.electivesLeft.length > 0 || officialGuidanceSheet.electivesRight.length > 0) && (() => {
                    const rowCount = Math.max(officialGuidanceSheet.electivesLeft.length, officialGuidanceSheet.electivesRight.length);
                    return [
                      <tr key="hdr-electives" className="official-gt-sem-row">
                        <th colSpan={6} className="official-gt-half-left">ELECTIVE COURSES</th>
                        <th colSpan={6}>ELECTIVE COURSES ( CONT. )</th>
                      </tr>,
                      <tr key="sub-electives" className="official-gt-col-row">
                        <th>Code</th>
                        <th>Course Title</th>
                        <th>Term</th>
                        <th>Preq.Code</th>
                        <th>Cr.</th>
                        <th className="official-gt-half-left">Gr.</th>
                        <th>Code</th>
                        <th>Course Title</th>
                        <th>Term</th>
                        <th>Preq.Code</th>
                        <th>Cr.</th>
                        <th>Gr.</th>
                      </tr>,
                      ...Array.from({ length: rowCount }, (_, idx) => {
                        const l = officialGuidanceSheet.electivesLeft[idx];
                        const r = officialGuidanceSheet.electivesRight[idx];
                        return (
                          <tr key={`row-elec-${idx}`}>
                            <td className={l?.shaded ? 'gt-shaded' : ''}>{l ? l.code : ''}</td>
                            <td className={`gt-title ${l?.shaded ? 'gt-shaded' : ''}`}>{l ? l.title : ''}</td>
                            <td className="gt-center">{l ? l.term : ''}</td>
                            <td className="gt-center">{l ? l.preq : ''}</td>
                            <td className="gt-center">{l ? l.cr : ''}</td>
                            <td className="gt-center gt-grade official-gt-half-left">{l ? l.gr : '--'}</td>
                            <td className={r?.shaded ? 'gt-shaded' : ''}>{r ? r.code : ''}</td>
                            <td className={`gt-title ${r?.shaded ? 'gt-shaded' : ''}`}>{r ? r.title : ''}</td>
                            <td className="gt-center">{r ? r.term : ''}</td>
                            <td className="gt-center">{r ? r.preq : ''}</td>
                            <td className="gt-center">{r ? r.cr : ''}</td>
                            <td className="gt-center gt-grade">{r ? r.gr : '--'}</td>
                          </tr>
                        );
                      })
                    ];
                  })()}
                </tbody>
              </table>

              <table className="official-gt-summary">
                <tbody>
                  <tr>
                    <th className="official-gt-sum-label">Semester</th>
                    {officialGuidanceSheet.recentSummary.map((col, idx) => (
                      <td key={`sum-sem-${idx}`}>
                        {col.termNum ? (
                          <div className="official-gt-sem-split">
                            <span>{col.termNum}</span>
                            <span>{col.year}</span>
                          </div>
                        ) : ''}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="official-gt-sum-label">Credits</th>
                    {officialGuidanceSheet.recentSummary.map((col, idx) => (
                      <td key={`sum-cr-${idx}`}>{col.credits}</td>
                    ))}
                  </tr>
                  <tr>
                    <th className="official-gt-sum-label">GPA</th>
                    {officialGuidanceSheet.recentSummary.map((col, idx) => (
                      <td key={`sum-gpa-${idx}`}>{col.gpa}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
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
    </div>
  );
};

export default StudentDashboard;
