const CLINICAL_SCENARIOS = [
  {
    id: "cardiology",
    title: "Chest Tightness & Dyspnea (Cardiology)",
    patientName: "Robert Chen",
    age: "58",
    gender: "Male",
    chiefComplaint: "Substernal chest pressure and shortness of breath for the last 2 hours",
    symptoms: "Pressure-like chest discomfort radiating to left shoulder, mild diaphoresis, moderate dyspnea on exertion, no nausea or syncope.",
    clinicalSummary: "58-year-old male presents with acute substernal chest tightness starting during light yard work. Described as a pressure radiating to the left shoulder. Symptoms are partially relieved by rest. Patient reports a history of hypertension and hyperlipidemia. Vital signs show mild tachycardia (HR 92) and blood pressure 142/88 mmHg.",
    clinicalImpression: "1. Rule out Acute Coronary Syndrome (ACS) / Angina Pectoris.\n2. Hypertensive Response.\n3. Schedule immediate ECG and cardiac enzymes (Troponin I).\n4. Refer to Emergency Dept if symptoms recur or worsen.",
    transcript: [
      { speaker: "Doctor", text: "Good morning, Mr. Chen. What brings you in today?" },
      { speaker: "Patient", text: "Well, doctor, I started feeling this heavy pressure in the center of my chest about two hours ago while I was working in the yard. It felt like something heavy was sitting right on me." },
      { speaker: "Doctor", text: "I see. Does the pain or pressure go anywhere else, like your neck or arms?" },
      { speaker: "Patient", text: "Yes, it actually spreads a bit into my left shoulder and down my upper arm. It's a dull ache there." },
      { speaker: "Doctor", text: "Are you feeling short of breath, sweaty, or nauseous?" },
      { speaker: "Patient", text: "I'm definitely a bit short of breath and broke out in a cold sweat when it first happened, but no nausea. The tightness has eased up a little since I sat down to rest, but it's still there." },
      { speaker: "Doctor", text: "Understood. Let's get an immediate ECG run and check your blood pressure. We need to rule out any cardiac events right away." }
    ]
  },
  {
    id: "pediatrics",
    title: "Acute Ear Pain & High Fever (Pediatrics)",
    patientName: "Liam Thompson",
    age: "4",
    gender: "Male",
    chiefComplaint: "Severe right ear pain, high irritability, and fever up to 102°F",
    symptoms: "Right-sided otalgia (tugging at ear), rhinorrhea, decreased appetite, sleep disruption, temperature of 101.8°F.",
    clinicalSummary: "4-year-old male brought in by mother due to 24 hours of acute right ear pain and fever. Mother reports the child has been pulling at his ear, crying frequently, and refusing solid foods. He had a mild cold last week. Otoscopic exam reveals a bulging, erythematous right tympanic membrane with loss of landmarks and purulent effusion. Left ear is normal.",
    clinicalImpression: "1. Acute Otitis Media (AOM), right ear.\n2. Acute rhinopharyngitis (resolving).\n3. Prescribe Amoxicillin 90 mg/kg/day divided twice daily for 10 days.\n4. Recommend Acetaminophen or Ibuprofen for pain and fever control.",
    transcript: [
      { speaker: "Doctor", text: "Hello Mrs. Thompson, and hello little Liam. What seems to be the trouble today?" },
      { speaker: "Mother", text: "Liam has been crying all night, doctor. He keeps pulling at his right ear and crying out. He woke up with a fever of 102 degrees this morning." },
      { speaker: "Doctor", text: "Poor guy. Has he had a cold recently?" },
      { speaker: "Mother", text: "Yes, he had a runny nose and a light cough last week, which seemed to clear up, but then this ear pain started suddenly yesterday evening." },
      { speaker: "Doctor", text: "Is he eating and drinking okay?" },
      { speaker: "Mother", text: "He drank some juice but refused his breakfast. He says it hurts to chew. He's very irritable." },
      { speaker: "Doctor", text: "Let's take a quick look inside his ears. Ah, yes, the right eardrum is very red, bulging, and cloudy with fluid behind it. The left side looks perfectly healthy." }
    ]
  },
  {
    id: "orthopedics",
    title: "Runner's Lateral Knee Pain (Orthopedics)",
    patientName: "Sarah Jenkins",
    age: "31",
    gender: "Female",
    chiefComplaint: "Sharp lateral right knee pain during and after long runs",
    symptoms: "Aching at the lateral femoral condyle, tightness in the lateral thigh, pain worsens when running downhill, mild swelling, no instability.",
    clinicalSummary: "31-year-old female recreational marathon runner presents with progressive lateral right knee pain over the last 3 weeks. Pain starts roughly 3 miles into a run, localized to the lateral joint line, and persists as a dull ache for several hours post-run. On exam, there is localized tenderness over the lateral femoral epicondyle and a positive Nobel's test. No joint effusion or ligamentous laxity noted.",
    clinicalImpression: "1. Iliotibial Band (ITB) Friction Syndrome, right knee.\n2. Mild patellofemoral tracking dysfunction.\n3. Recommend temporary activity modification (reduce running distance/hills), ice application, foam rolling, and hip abductor strengthening exercises.\n4. Physical therapy referral.",
    transcript: [
      { speaker: "Doctor", text: "Hi Sarah, how can I help you today?" },
      { speaker: "Patient", text: "Hi Doctor. I'm training for a marathon, but I've been getting this sharp pain on the outside of my right knee. It starts around the third mile and gets so bad I have to stop, especially when running downhill." },
      { speaker: "Doctor", text: "Have you noticed any swelling or feels like the knee is giving out?" },
      { speaker: "Patient", text: "No swelling really, and it feels stable, just a very sharp ache right on the outer bump of the knee. After I stop, it throbs for hours." },
      { speaker: "Doctor", text: "Let's do some physical tests. I'm going to press right here on the lateral condyle and bend your knee... does that pinch?" },
      { speaker: "Patient", text: "Yes! That's exactly where it hurts." },
      { speaker: "Doctor", text: "That indicates irritation of your iliotibial band as it slides over the bone. We need to work on strengthening your glutes and stretch out that hip." }
    ]
  }
];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLINICAL_SCENARIOS;
}
