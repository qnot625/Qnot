// ============================================
// Q-NOT MOCK DATA
// Shared placeholder data so numbers stay
// consistent across every page in the demo.
// ============================================

const QNOT_DATA = {
  organization: {
    name: "ABC Diagnostic Centre",
    branch: "Bodija Branch, Ibadan",
    rating: 4.8,
    hours: "8:00 AM – 6:00 PM",
  },

  kpisToday: {
    appointments: { value: 128, delta: "+12%", direction: "up" },
    waiting: { value: 14, delta: "+3", direction: "down" },
    avgWait: { value: "9 min", delta: "-2 min", direction: "up" },
    served: { value: 96, delta: "+8%", direction: "up" },
  },

  services: [
    { name: "Blood Test", duration: "15 min", price: "₦3,500" },
    { name: "MRI Scan", duration: "45 min", price: "₦65,000" },
    { name: "CT Scan", duration: "30 min", price: "₦48,000" },
    { name: "Consultation", duration: "20 min", price: "₦8,000" },
    { name: "Ultrasound", duration: "25 min", price: "₦12,000" },
  ],

  appointments: [
    { id: "QN-1042", customer: "Amaka Obi", service: "Blood Test", time: "9:00 AM", status: "completed", staff: "Dr. Femi" },
    { id: "QN-1043", customer: "Tunde Bakare", service: "MRI Scan", time: "9:30 AM", status: "serving", staff: "Dr. Kemi" },
    { id: "QN-1044", customer: "Chidinma Eze", service: "Consultation", time: "10:00 AM", status: "waiting", staff: "Dr. Femi" },
    { id: "QN-1045", customer: "Bola Adewale", service: "Ultrasound", time: "10:15 AM", status: "waiting", staff: "Dr. Kemi" },
    { id: "QN-1046", customer: "Ifeoma Nwosu", service: "CT Scan", time: "10:45 AM", status: "delayed", staff: "Dr. Femi" },
    { id: "QN-1047", customer: "Segun Alabi", service: "Blood Test", time: "11:00 AM", status: "waiting", staff: "Dr. Kemi" },
  ],

  queue: {
    waiting: [
      { number: "A-014", name: "Chidinma Eze", service: "Consultation", waitSince: "9:52 AM" },
      { number: "A-015", name: "Bola Adewale", service: "Ultrasound", waitSince: "10:01 AM" },
      { number: "A-016", name: "Segun Alabi", service: "Blood Test", waitSince: "10:04 AM" },
    ],
    called: [
      { number: "A-013", name: "Ifeoma Nwosu", service: "CT Scan", waitSince: "9:48 AM" },
    ],
    serving: [
      { number: "A-012", name: "Tunde Bakare", service: "MRI Scan", waitSince: "9:30 AM" },
    ],
    completed: [
      { number: "A-011", name: "Amaka Obi", service: "Blood Test", waitSince: "9:00 AM" },
      { number: "A-010", name: "Wale Ogundipe", service: "Consultation", waitSince: "8:40 AM" },
    ],
  },

  staffList: [
    { name: "Dr. Femi Ajayi", role: "Consultant", status: "serving", today: 8 },
    { name: "Dr. Kemi Balogun", role: "Consultant", status: "serving", today: 6 },
    { name: "Yemi Alade", role: "Receptionist", status: "online", today: 22 },
    { name: "Hassan Bello", role: "Lab Technician", status: "offline", today: 4 },
  ],

  currentCustomer: {
    number: "A-012",
    name: "Tunde Bakare",
    service: "MRI Scan",
    reason: "Follow-up scan for lower back pain",
    notes: "Patient reports mild improvement since last visit. Referred by Dr. Kemi Balogun.",
    waitTime: "8 min",
  },

  liveQueue: {
    yourNumber: "A-016",
    position: 3,
    ahead: 2,
    estimatedWait: "18 min",
    currentlyServing: "A-012",
    steps: ["Booked", "Checked In", "Waiting", "Serving", "Completed"],
    currentStep: 2,
  },

  bookingConfirmation: {
    appointmentId: "QN-1048",
    organization: "ABC Diagnostic Centre",
    service: "Blood Test",
    date: "July 24, 2026",
    time: "10:30 AM",
    branch: "Bodija Branch, Ibadan",
  },

  weeklyChart: [40, 55, 48, 70, 65, 90, 60],
  weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],

  aiInsights: [
    {
      title: "Monday mornings are your busiest period",
      body: "Appointment volume is 34% higher between 9–11 AM on Mondays compared to other weekdays.",
      tag: "Pattern",
    },
    {
      title: "Increase staffing between 9 AM and 12 PM",
      body: "Adding one more staff member during this window could reduce average wait time by an estimated 6 minutes.",
      tag: "Recommendation",
    },
    {
      title: "15% of appointments are missed",
      body: "No-shows are concentrated in afternoon slots. Consider adding a reminder 30 minutes before arrival.",
      tag: "Alert",
    },
    {
      title: "MRI bookings increased by 18%",
      body: "Demand for MRI scans has grown steadily over the past 3 weeks. Consider expanding available slots.",
      tag: "Trend",
    },
  ],
};
