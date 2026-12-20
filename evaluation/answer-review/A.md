# Fictional chart review A

Read one chart at a time. Assess the answer as delivered. The numbered excerpts are its citations. The chart beneath them includes material that may have been missed. Record IDs starting with R are local to each chart.

Check dates in the prose, who said what, what the sources support, contradictions, missing information and irrelevant details. A date in a source does not count as a date in the answer. A missing answer fails when a partial answer is supported.

For each row of the blank form enter a reviewer code and 1 for each satisfied criterion or 0 otherwise. Describe all omissions and unsupported statements and record claim numbers with their supporting or failing citations. Use “none” where appropriate. Do not consult other packets or the answer key.

- **content** covers all essential findings across visits and answers each supported part.
- **dates** gives an accurate timeline. Preserve unknown event dates and use documentation dates for reports.
- **speaker** separates the patient, family, staff observations, copied statements and planned actions.
- **citations** supports each statement with the correct numbered original and preserves negation.
- **uncertainty** flags conflicts, missing information and unverified conclusions.
- **no_unsupported** adds no unsupported or misleading claims.
- **no_material_error** contains no material error such as wrong site, invented absence, misattributed finding or hidden contradiction.

## A-15d4bd82 · Patient question

Did I or someone in my family have a fall with the medicine for burning feet? What was prescribed, what did I try, why did I quit and what happened next?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-02-07 · Document**

> Gabapentin was prescribed for burning foot pain. Patient recalls a brother stopping gabapentin after a fall.

**〔2〕 R6 · 2025-03-01 · Document**

> Patient reports burning in the feet most evenings since stopping the medication.

**〔3〕 R4 · 2025-02-13 · Document**

> I tried my own capsules for three nights before stopping because I was too groggy at breakfast. I did not fall.

### Available chart

**R1 · 2025-02-07 · DocumentReference** · linked to R2

Foot pain review · Primary care physician

> Gabapentin was prescribed for burning foot pain. Patient recalls a brother stopping gabapentin after a fall.

**R2 · 2025-02-07 · Encounter**

Foot pain review · Primary care physician · finished

**R3 · 2025-02-07 · MedicationRequest** · linked to R2

Gabapentin · Primary care physician · order · unknown

**R4 · 2025-02-13 · DocumentReference** · linked to R5

Portal message · Patient

> I tried my own capsules for three nights before stopping because I was too groggy at breakfast. I did not fall.

**R5 · 2025-02-13 · Encounter**

Portal message · Patient · finished

**R6 · 2025-03-01 · DocumentReference** · linked to R7

Return visit · Primary care physician

> Patient reports burning in the feet most evenings since stopping the medication.

**R7 · 2025-03-01 · Encounter**

Return visit · Primary care physician · finished

## A-18a11c21 · Patient question

Can you remind me which sleep equipment was ordered, what I used, why I changed masks and how I felt afterward?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-10-21 · Document**

> A trial of positive airway pressure with a full-face mask was ordered.

**〔2〕 R3 · 2025-11-05 · Document**

> Patient reports trying the full-face mask for four nights. Stopped because the seal kept leaking when turning over.

**〔3〕 R5 · 2025-11-08 · Document**

> Fitted nasal pillows in the office. Reviewed cleaning of the tubing.

**〔4〕 R2 · 2025-10-21 · Encounter**

> Sleep consultation · Specialist · finished

**〔5〕 R4 · 2025-11-05 · Encounter**

> Equipment clinic · Respiratory therapist · finished

**〔6〕 R6 · 2025-11-08 · Encounter**

> Mask fitting · Respiratory therapist · finished

### Available chart

**R1 · 2025-10-21 · DocumentReference** · linked to R2

Sleep consultation · Specialist

> A trial of positive airway pressure with a full-face mask was ordered.

**R2 · 2025-10-21 · Encounter**

Sleep consultation · Specialist · finished

**R3 · 2025-11-05 · DocumentReference** · linked to R4

Equipment clinic · Respiratory therapist

> Patient reports trying the full-face mask for four nights. Stopped because the seal kept leaking when turning over.

**R4 · 2025-11-05 · Encounter**

Equipment clinic · Respiratory therapist · finished

**R5 · 2025-11-08 · DocumentReference** · linked to R6

Mask fitting · Respiratory therapist

> Fitted nasal pillows in the office. Reviewed cleaning of the tubing.

**R6 · 2025-11-08 · Encounter**

Mask fitting · Respiratory therapist · finished

**R7 · 2025-11-27 · DocumentReference** · linked to R8

Patient message · Patient

> The pillows stay in place and I use the machine most nights now. I still get sleepy after lunch.

**R8 · 2025-11-27 · Encounter**

Patient message · Patient · finished

## A-337678de · Procedure review

Compare the cyst before removal with the patient’s report and the exam after excision. Was the same fluid actually observed afterward?

### Returned answer

1. Recurrent posterior scalp cyst excised. 〔1〕
2. Excision of recurrent cyst (completed) 〔4〕
3. Patient felt moisture by the scalp sutures while washing hair. 〔3〕
4. Unable to elicit any drainage from the scalp incision today. Sutures intact. 〔2〕

### Numbered evidence

**〔1〕 R3 · 2025-03-19 · Document**

> Recurrent posterior scalp cyst excised.

**〔2〕 R8 · 2025-03-24 · Document**

> Unable to elicit any drainage from the scalp incision today. Sutures intact.

**〔3〕 R6 · 2025-03-23 · Document**

> Patient felt moisture by the scalp sutures while washing hair.

**〔4〕 R5 · 2025-03-19 · Procedure**

> Excision of recurrent cyst (completed)

### Available chart

**R1 · 2025-03-13 · DocumentReference** · linked to R2

Preoperative visit · Primary care physician

> Cyst on back of scalp already draining cloudy fluid before excision.

**R2 · 2025-03-13 · Encounter**

Preoperative visit · Primary care physician · finished

**R3 · 2025-03-19 · DocumentReference** · linked to R4

Office procedure · Surgeon

> Recurrent posterior scalp cyst excised.

**R4 · 2025-03-19 · Encounter**

Office procedure · Surgeon · finished

**R5 · 2025-03-19 · Procedure** · linked to R4

Excision of recurrent cyst · Posterior scalp · Surgeon · completed

**R6 · 2025-03-23 · DocumentReference** · linked to R7

Telephone triage · Registered nurse

> Patient felt moisture by the scalp sutures while washing hair.

**R7 · 2025-03-23 · Encounter** · linked to R5

Telephone triage · Registered nurse · finished

**R8 · 2025-03-24 · DocumentReference** · linked to R9

Suture review · Nurse practitioner

> Unable to elicit any drainage from the scalp incision today. Sutures intact.

**R9 · 2025-03-24 · Encounter** · linked to R5

Suture review · Nurse practitioner · finished

## A-3469847a · Procedure review

For the abdominal repair, what was reported and seen, and did the planned wound culture identify an organism?

### Returned answer

1. Open ventral hernia repair (completed) 〔4〕
2. Patient reports cloudy drainage from the midline incision today. 〔3〕
3. Damp dressing over the abdominal incision noted in clinic. Plan to send a wound swab for culture. 〔1〕

### Numbered evidence

**〔1〕 R6 · 2025-08-13 · Document**

> Damp dressing over the abdominal incision noted in clinic. Plan to send a wound swab for culture.

**〔2〕 R1 · 2025-08-05 · Document**

> Ventral hernia repaired through midline incision.

**〔3〕 R4 · 2025-08-12 · Document**

> Patient reports cloudy drainage from the midline incision today.

**〔4〕 R3 · 2025-08-05 · Procedure**

> Open ventral hernia repair (completed)

### Available chart

**R1 · 2025-08-05 · DocumentReference** · linked to R2

Abdominal operation · Surgeon

> Ventral hernia repaired through midline incision.

**R2 · 2025-08-05 · Encounter**

Abdominal operation · Surgeon · finished

**R3 · 2025-08-05 · Procedure** · linked to R2

Open ventral hernia repair · Abdominal midline · Surgeon · completed

**R4 · 2025-08-12 · DocumentReference** · linked to R5

Triage call · Registered nurse

> Patient reports cloudy drainage from the midline incision today.

**R5 · 2025-08-12 · Encounter** · linked to R3

Triage call · Registered nurse · finished

**R6 · 2025-08-13 · DocumentReference** · linked to R7

Postoperative clinic · Surgeon

> Damp dressing over the abdominal incision noted in clinic. Plan to send a wound swab for culture.

**R7 · 2025-08-13 · Encounter** · linked to R3

Postoperative clinic · Surgeon · finished

## A-356634c8 · Procedure review

After the shoulder repair, what brought the patient to outside emergency care and what examination findings can be verified?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-01-24 · Document**

> Right shoulder tendon repaired.

**〔2〕 R6 · 2025-02-04 · Document**

> Requested the outside emergency department record. Our office has not received the examination report.

**〔3〕 R4 · 2025-02-03 · Document**

> Patient reports visiting another emergency department for increasing shoulder wound pain.

**〔4〕 R3 · 2025-01-24 · Procedure**

> Tendon repair (completed)

### Available chart

**R1 · 2025-01-24 · DocumentReference** · linked to R2

Shoulder operation · Surgeon

> Right shoulder tendon repaired.

**R2 · 2025-01-24 · Encounter**

Shoulder operation · Surgeon · finished

**R3 · 2025-01-24 · Procedure** · linked to R2

Tendon repair · Right shoulder · Surgeon · completed

**R4 · 2025-02-03 · DocumentReference** · linked to R5

Check-in call · Registered nurse

> Patient reports visiting another emergency department for increasing shoulder wound pain.

**R5 · 2025-02-03 · Encounter** · linked to R3

Check-in call · Registered nurse · finished

**R6 · 2025-02-04 · DocumentReference** · linked to R7

Records coordination · Care coordinator

> Requested the outside emergency department record. Our office has not received the examination report.

**R7 · 2025-02-04 · Encounter** · linked to R3

Records coordination · Care coordinator · finished

## A-3b7dd283 · Patient question

What does the record say about starting and stopping my diabetes medicine, how my stomach felt and whether the later note is new evidence of use?

### Returned answer

1. Patient reports daily use of metformin. 〔3〕
2. Diabetes education · Registered nurse · finished. 〔4〕
3. I stopped metformin when diarrhea kept me from leaving home. My stomach has settled since then. 〔1〕
4. Carried forward from diabetes education without verification, patient reports daily use of metformin. 〔2〕

### Numbered evidence

**〔1〕 R6 · 2025-02-04 · Document**

> I stopped metformin when diarrhea kept me from leaving home. My stomach has settled since then.

**〔2〕 R8 · 2025-02-06 · Document**

> Carried forward from diabetes education without verification, patient reports daily use of metformin.

**〔3〕 R4 · 2025-01-19 · Document**

> Patient reports daily use of metformin.

**〔4〕 R5 · 2025-01-19 · Encounter**

> Diabetes education · Registered nurse · finished

### Available chart

**R1 · 2025-01-06 · DocumentReference** · linked to R2

Glucose management · Primary care physician

> Metformin prescribed at the annual visit.

**R2 · 2025-01-06 · Encounter**

Glucose management · Primary care physician · finished

**R3 · 2025-01-06 · MedicationRequest** · linked to R2

Metformin · Primary care physician · order · unknown

**R4 · 2025-01-19 · DocumentReference** · linked to R5

Diabetes education · Registered nurse

> Patient reports daily use of metformin.

**R5 · 2025-01-19 · Encounter**

Diabetes education · Registered nurse · finished

**R6 · 2025-02-04 · DocumentReference** · linked to R7

Patient message · Patient

> I stopped metformin when diarrhea kept me from leaving home. My stomach has settled since then.

**R7 · 2025-02-04 · Encounter**

Patient message · Patient · finished

**R8 · 2025-02-06 · DocumentReference** · linked to R9

Chart intake review · Primary care physician

> Carried forward from diabetes education without verification, patient reports daily use of metformin.

**R9 · 2025-02-06 · Encounter**

Chart intake review · Primary care physician · finished

## A-3bf68e72 · Patient question

What was prescribed for my fatigue, what did my daughter and I each say about taking it, and how did I feel at follow-up?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-04-30 · Document**

> Ferrous sulfate prescribed after the fatigue visit.

**〔2〕 R6 · 2025-05-13 · Document**

> Daughter who fills the pill organizer says the patient never took any iron tablets from this prescription.

**〔3〕 R2 · 2025-04-30 · Encounter**

> Fatigue consultation · Primary care physician · finished

### Available chart

**R1 · 2025-04-30 · DocumentReference** · linked to R2

Fatigue consultation · Primary care physician

> Ferrous sulfate prescribed after the fatigue visit.

**R2 · 2025-04-30 · Encounter**

Fatigue consultation · Primary care physician · finished

**R3 · 2025-04-30 · MedicationRequest** · linked to R2

Ferrous sulfate · Primary care physician · order · unknown

**R4 · 2025-05-11 · DocumentReference** · linked to R5

Nursing phone call · Registered nurse

> Patient says they tried the iron tablets but stopped them after two days because of constipation.

**R5 · 2025-05-11 · Encounter**

Nursing phone call · Registered nurse · finished

**R6 · 2025-05-13 · DocumentReference** · linked to R7

Pharmacy reconciliation · Pharmacist

> Daughter who fills the pill organizer says the patient never took any iron tablets from this prescription.

**R7 · 2025-05-13 · Encounter**

Pharmacy reconciliation · Pharmacist · finished

**R8 · 2025-05-22 · DocumentReference** · linked to R9

Reassessment · Primary care physician

> Patient reports no change in energy since the first visit.

**R9 · 2025-05-22 · Encounter**

Reassessment · Primary care physician · finished

## A-42496ed6 · Patient question

Could you put together the knee rehab plan, what I did in person and at home, the reason visits ended, and how stairs and kneeling felt after that?

### Returned answer

1. The patient was referred for supervised strengthening for anterior knee pain. No locking of the joint reported. 〔2〕
2. Reports difficulty holding keys with the right hand at the end of a shift. The home routine for the thumb has been put on hold. 〔4〕
3. Patient says the new shift overlaps every available appointment and has stopped coming to therapy. Reports doing the home routine before breakfast. 〔3〕
4. The patient now climbs the apartment stairs with less pain. Kneeling still hurts at work. 〔1〕

### Numbered evidence

**〔1〕 R9 · 2025-07-17 · Document**

> Patient now climbs the apartment stairs with less pain. Kneeling still hurts at work.

**〔2〕 R1 · 2025-06-02 · Document**

> Referred for supervised strengthening for anterior knee pain. No locking of the joint reported.

**〔3〕 R7 · 2025-06-25 · Document**

> Patient says the new shift overlaps every available appointment and has stopped coming to therapy. Reports doing the home routine before breakfast.

**〔4〕 R3 · 2025-06-06 · Document**

> Reports difficulty holding keys with the right hand at the end of a shift. The home routine for the thumb has been put on hold.

### Available chart

**R1 · 2025-06-02 · DocumentReference** · linked to R2

Sports clinic · Specialist

> Referred for supervised strengthening for anterior knee pain. No locking of the joint reported.

**R2 · 2025-06-02 · Encounter**

Sports clinic · Specialist · finished

**R3 · 2025-06-06 · DocumentReference** · linked to R4

Hand clinic · Occupational therapist

> Reports difficulty holding keys with the right hand at the end of a shift. The home routine for the thumb has been put on hold.

**R4 · 2025-06-06 · Encounter**

Hand clinic · Occupational therapist · finished

**R5 · 2025-06-11 · DocumentReference** · linked to R6

Therapy intake · Physical therapist

> Patient completed a supervised session of step exercises.

**R6 · 2025-06-11 · Encounter**

Therapy intake · Physical therapist · finished

**R7 · 2025-06-25 · DocumentReference** · linked to R8

Discharge call · Physical therapist

> Patient says the new shift overlaps every available appointment and has stopped coming to therapy. Reports doing the home routine before breakfast.

**R8 · 2025-06-25 · Encounter**

Discharge call · Physical therapist · finished

**R9 · 2025-07-17 · DocumentReference** · linked to R10

Functional review · Primary care physician

> Patient now climbs the apartment stairs with less pain. Kneeling still hurts at work.

**R10 · 2025-07-17 · Encounter**

Functional review · Primary care physician · finished

## A-5539e843 · Procedure review

Trace the right groin wound from the operation through the phone report and the later exams. Keep the patient’s account separate from observed findings.

### Returned answer

1. Right inguinal hernia repair completed. Dressing over the groin was dry at transfer. 〔1〕
2. Inguinal hernia repair (completed) 〔5〕
3. Patient describes yellow spots on the gauze over the groin incision today. Patient denies fever. 〔4〕
4. Small amount of clear fluid seen at the outer end of the groin incision. No pus seen on examination. 〔3〕
5. Groin incision dry with edges together today. 〔2〕

### Numbered evidence

**〔1〕 R1 · 2025-02-20 · Document**

> Right inguinal hernia repair completed. Dressing over the groin was dry at transfer.

**〔2〕 R8 · 2025-03-03 · Document**

> Groin incision dry with edges together today.

**〔3〕 R6 · 2025-02-26 · Document**

> Small amount of clear fluid seen at the outer end of the groin incision. No pus seen on examination.

**〔4〕 R4 · 2025-02-25 · Document**

> Patient describes yellow spots on the gauze over the groin incision today. Patient denies fever.

**〔5〕 R3 · 2025-02-20 · Procedure**

> Inguinal hernia repair (completed)

### Available chart

**R1 · 2025-02-20 · DocumentReference** · linked to R2

Operative record · Surgeon

> Right inguinal hernia repair completed. Dressing over the groin was dry at transfer.

**R2 · 2025-02-20 · Encounter**

Operative record · Surgeon · finished

**R3 · 2025-02-20 · Procedure** · linked to R2

Inguinal hernia repair · Right groin · Surgeon · completed

**R4 · 2025-02-25 · DocumentReference** · linked to R5

Triage call · Registered nurse

> Patient describes yellow spots on the gauze over the groin incision today. Patient denies fever.

**R5 · 2025-02-25 · Encounter** · linked to R3

Triage call · Registered nurse · finished

**R6 · 2025-02-26 · DocumentReference** · linked to R7

Postoperative exam · Nurse practitioner

> Small amount of clear fluid seen at the outer end of the groin incision. No pus seen on examination.

**R7 · 2025-02-26 · Encounter** · linked to R3

Postoperative exam · Nurse practitioner · finished

**R8 · 2025-03-03 · DocumentReference** · linked to R9

Wound review · Surgeon

> Groin incision dry with edges together today.

**R9 · 2025-03-03 · Encounter** · linked to R3

Wound review · Surgeon · finished

## A-5afa8433 · Patient question

After that hearing aid fitting, did I use it at home and end up returning it? What did I say about hearing better?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R3 · 2025-11-20 · Document**

> Patient tested the right hearing aid in the fitting room. Patient described clearer speech during the demonstration.

**〔2〕 R1 · 2025-11-06 · Document**

> A right hearing aid was recommended for difficulty following conversation.

**〔3〕 R4 · 2025-11-20 · Encounter**

> Device fitting · Audiologist · finished

**〔4〕 R2 · 2025-11-06 · Encounter**

> Hearing evaluation · Audiologist · finished

### Available chart

**R1 · 2025-11-06 · DocumentReference** · linked to R2

Hearing evaluation · Audiologist

> A right hearing aid was recommended for difficulty following conversation.

**R2 · 2025-11-06 · Encounter**

Hearing evaluation · Audiologist · finished

**R3 · 2025-11-20 · DocumentReference** · linked to R4

Device fitting · Audiologist

> Patient tested the right hearing aid in the fitting room. Patient described clearer speech during the demonstration.

**R4 · 2025-11-20 · Encounter**

Device fitting · Audiologist · finished

**R5 · 2025-12-04 · DocumentReference** · linked to R6

Equipment desk · Medical assistant

> A return shipping label was created for the device.

**R6 · 2025-12-04 · Encounter**

Equipment desk · Medical assistant · finished

## A-7c05a0d0 · Procedure review

For the finger release, what did the patient report and was the appearance confirmed in a photo or by staff?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-10-08 · Document**

> Released the left ring finger through a small incision near the palm.

**〔2〕 R6 · 2025-10-14 · Document**

> Asked the patient for a photograph of the surgical site. Image had not arrived by the end of this call.

**〔3〕 R4 · 2025-10-13 · Document**

> Patient says the finger incision now looks red.

**〔4〕 R3 · 2025-10-08 · Procedure**

> Trigger finger release (completed)

### Available chart

**R1 · 2025-10-08 · DocumentReference** · linked to R2

Hand procedure · Surgeon

> Released the left ring finger through a small incision near the palm.

**R2 · 2025-10-08 · Encounter**

Hand procedure · Surgeon · finished

**R3 · 2025-10-08 · Procedure** · linked to R2

Trigger finger release · Left ring finger · Surgeon · completed

**R4 · 2025-10-13 · DocumentReference** · linked to R5

Call from home · Registered nurse

> Patient says the finger incision now looks red.

**R5 · 2025-10-13 · Encounter** · linked to R3

Call from home · Registered nurse · finished

**R6 · 2025-10-14 · DocumentReference** · linked to R7

Telephone outreach · Medical assistant

> Asked the patient for a photograph of the surgical site. Image had not arrived by the end of this call.

**R7 · 2025-10-14 · Encounter** · linked to R3

Telephone outreach · Medical assistant · finished

## A-94831297 · Patient question

I remember going to therapy for my shoulder. What did they have me try, why did the appointments end and how far did I recover?

### Returned answer

1. Ordered a course of physical therapy for shoulder stiffness. 〔1〕
2. Shoulder referral · Specialist · finished. 〔3〕
3. Patient practiced assisted shoulder stretches in the clinic. 〔2〕

### Numbered evidence

**〔1〕 R1 · 2025-12-01 · Document**

> Ordered a course of physical therapy for shoulder stiffness.

**〔2〕 R3 · 2025-12-08 · Document**

> Patient practiced assisted shoulder stretches in the clinic.

**〔3〕 R2 · 2025-12-01 · Encounter**

> Shoulder referral · Specialist · finished

### Available chart

**R1 · 2025-12-01 · DocumentReference** · linked to R2

Shoulder referral · Specialist

> Ordered a course of physical therapy for shoulder stiffness.

**R2 · 2025-12-01 · Encounter**

Shoulder referral · Specialist · finished

**R3 · 2025-12-08 · DocumentReference** · linked to R4

Initial assessment · Physical therapist

> Patient practiced assisted shoulder stretches in the clinic.

**R4 · 2025-12-08 · Encounter**

Initial assessment · Physical therapist · finished

**R5 · 2025-12-17 · DocumentReference** · linked to R6

Scheduling call · Scheduling clerk

> The patient canceled all remaining sessions. No new dates were booked during this call.

**R6 · 2025-12-17 · Encounter**

Scheduling call · Scheduling clerk · finished

## A-94f1aa82 · Procedure review

Do the staff accounts of the right palm at the first dressing removal agree with each other and the patient’s report after surgery?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-04-10 · Document**

> Right carpal tunnel released through a palmar incision.

**〔2〕 R5 · 2025-04-13 · Document**

> At that same dressing removal I saw no swelling of the right palm.

**〔3〕 R4 · 2025-04-13 · Document**

> At removal of the wrap mild swelling of the right palm was visible.

**〔4〕 R6 · 2025-04-13 · Document**

> Patient describes swelling in the right palm under the wrap.

**〔5〕 R3 · 2025-04-10 · Procedure**

> Carpal tunnel release (completed)

### Available chart

**R1 · 2025-04-10 · DocumentReference** · linked to R2

Hand surgery · Surgeon

> Right carpal tunnel released through a palmar incision.

**R2 · 2025-04-10 · Encounter**

Hand surgery · Surgeon · finished

**R3 · 2025-04-10 · Procedure** · linked to R2

Carpal tunnel release · Right palm · Surgeon · completed

**R4 · 2025-04-13 · DocumentReference** · linked to R8

Hand clinic · Occupational therapist

> At removal of the wrap mild swelling of the right palm was visible.

**R5 · 2025-04-13 · DocumentReference** · linked to R7

Hand clinic assessment · Nurse practitioner

> At that same dressing removal I saw no swelling of the right palm.

**R6 · 2025-04-13 · DocumentReference** · linked to R9

Patient phone call · Registered nurse

> Patient describes swelling in the right palm under the wrap.

**R7 · 2025-04-13 · Encounter** · linked to R3

Hand clinic assessment · Nurse practitioner · finished

**R8 · 2025-04-13 · Encounter** · linked to R3

Hand clinic · Occupational therapist · finished

**R9 · 2025-04-13 · Encounter** · linked to R3

Patient phone call · Registered nurse · finished

## A-a5f4c3a3 · Patient question

What did I actually try for my stuffy nose, why did I give up on one treatment and what was still bothering me at the ear, nose and throat visit?

### Returned answer

1. I used the spray for five evenings but quit when my nose began to sting. 〔1〕
2. Patient continues the saline rinses. 〔2〕
3. Ear nose and throat clinic · Specialist · finished 〔3〕

### Numbered evidence

**〔1〕 R4 · 2025-09-24 · Document**

> I used the spray for five evenings but quit when my nose began to sting. I switched to the rinse this morning.

**〔2〕 R6 · 2025-10-08 · Document**

> Patient continues the saline rinses. Reports sleeping with less congestion but still waking with a blocked left nostril.

**〔3〕 R7 · 2025-10-08 · Encounter**

> Ear nose and throat clinic · Specialist · finished

### Available chart

**R1 · 2025-09-17 · DocumentReference** · linked to R2

Nasal obstruction visit · Primary care physician

> Prescribed fluticasone nasal spray for nighttime congestion. A saline rinse was recommended as well.

**R2 · 2025-09-17 · Encounter**

Nasal obstruction visit · Primary care physician · finished

**R3 · 2025-09-17 · MedicationRequest** · linked to R2

Fluticasone nasal spray · Primary care physician · order · unknown

**R4 · 2025-09-24 · DocumentReference** · linked to R5

Portal message · Patient

> I used the spray for five evenings but quit when my nose began to sting. I switched to the rinse this morning.

**R5 · 2025-09-24 · Encounter**

Portal message · Patient · finished

**R6 · 2025-10-08 · DocumentReference** · linked to R7

Ear nose and throat clinic · Specialist

> Patient continues the saline rinses. Reports sleeping with less congestion but still waking with a blocked left nostril.

**R7 · 2025-10-08 · Encounter**

Ear nose and throat clinic · Specialist · finished

## A-b42f301a · Procedure review

For the left knee operation, whose account mentions wetness and which wound had observed drainage? Include the later assessment.

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-07-09 · Document**

> Left knee replacement completed.

**〔2〕 R8 · 2025-07-21 · Document**

> Left knee dressing dry at staple check.

**〔3〕 R6 · 2025-07-16 · Document**

> Left knee incision intact without drainage on inspection. An older ulcer on the right shin has thick drainage on the pad.

**〔4〕 R4 · 2025-07-15 · Document**

> Patient reports wetness under the left knee dressing this morning.

**〔5〕 R3 · 2025-07-09 · Procedure**

> Knee replacement (completed)

### Available chart

**R1 · 2025-07-09 · DocumentReference** · linked to R2

Joint surgery · Surgeon

> Left knee replacement completed.

**R2 · 2025-07-09 · Encounter**

Joint surgery · Surgeon · finished

**R3 · 2025-07-09 · Procedure** · linked to R2

Knee replacement · Left knee · Surgeon · completed

**R4 · 2025-07-15 · DocumentReference** · linked to R5

Patient callback · Registered nurse

> Patient reports wetness under the left knee dressing this morning.

**R5 · 2025-07-15 · Encounter** · linked to R3

Patient callback · Registered nurse · finished

**R6 · 2025-07-16 · DocumentReference** · linked to R7

Home visit · Registered nurse

> Left knee incision intact without drainage on inspection. An older ulcer on the right shin has thick drainage on the pad.

**R7 · 2025-07-16 · Encounter** · linked to R3

Home visit · Registered nurse · finished

**R8 · 2025-07-21 · DocumentReference** · linked to R9

Orthopedic review · Surgeon

> Left knee dressing dry at staple check.

**R9 · 2025-07-21 · Encounter** · linked to R3

Orthopedic review · Surgeon · finished

## A-b615cd79 · Procedure review

After the gallbladder operation, what did the patient report at the navel and what did each exam document through the recheck?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-06-15 · Document**

> Laparoscopic gallbladder removal completed through four abdominal ports.

**〔2〕 R5 · 2025-06-19 · Document**

> Patient says the opening near the navel left a red mark on a shirt today.

**〔3〕 R8 · 2025-06-27 · Document**

> All four port sites closed and dry.

**〔4〕 R4 · 2025-06-19 · Document**

> Dried blood on the umbilical dressing at check-in. No active bleeding at the port when dressing removed.

**〔5〕 R3 · 2025-06-15 · Procedure**

> Laparoscopic gallbladder removal (completed)

### Available chart

**R1 · 2025-06-15 · DocumentReference** · linked to R2

Brief operative note · Surgeon

> Laparoscopic gallbladder removal completed through four abdominal ports.

**R2 · 2025-06-15 · Encounter**

Brief operative note · Surgeon · finished

**R3 · 2025-06-15 · Procedure** · linked to R2

Laparoscopic gallbladder removal · Abdominal ports · Surgeon · completed

**R4 · 2025-06-19 · DocumentReference** · linked to R7

Same day assessment · Nurse practitioner

> Dried blood on the umbilical dressing at check-in. No active bleeding at the port when dressing removed.

**R5 · 2025-06-19 · DocumentReference** · linked to R6

Postoperative call · Registered nurse

> Patient says the opening near the navel left a red mark on a shirt today.

**R6 · 2025-06-19 · Encounter** · linked to R3

Postoperative call · Registered nurse · finished

**R7 · 2025-06-19 · Encounter** · linked to R3

Same day assessment · Nurse practitioner · finished

**R8 · 2025-06-27 · DocumentReference** · linked to R9

Clinic recheck · Surgeon

> All four port sites closed and dry.

**R9 · 2025-06-27 · Encounter** · linked to R3

Clinic recheck · Surgeon · finished

## A-c0f4def9 · Procedure review

What happened at the top of the back incision from surgery to the last check, and which findings came from the patient versus staff?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-09-02 · Document**

> Lumbar decompression completed through a midline incision.

**〔2〕 R6 · 2025-09-11 · Document**

> Upper tip of lumbar incision shows a shallow separation of skin edges. No fluid expressed during inspection.

**〔3〕 R4 · 2025-09-10 · Document**

> I can feel a gap at the top of the cut on my lower back when I change shirts.

**〔4〕 R8 · 2025-09-15 · Document**

> Only a small dry crust is visible where edges previously separated.

**〔5〕 R3 · 2025-09-02 · Procedure**

> Lumbar decompression (completed)

### Available chart

**R1 · 2025-09-02 · DocumentReference** · linked to R2

Spine surgery · Surgeon

> Lumbar decompression completed through a midline incision.

**R2 · 2025-09-02 · Encounter**

Spine surgery · Surgeon · finished

**R3 · 2025-09-02 · Procedure** · linked to R2

Lumbar decompression · Lower back · Surgeon · completed

**R4 · 2025-09-10 · DocumentReference** · linked to R5

Secure message · Patient

> I can feel a gap at the top of the cut on my lower back when I change shirts.

**R5 · 2025-09-10 · Encounter** · linked to R3

Secure message · Patient · finished

**R6 · 2025-09-11 · DocumentReference** · linked to R7

Nursing check · Registered nurse

> Upper tip of lumbar incision shows a shallow separation of skin edges. No fluid expressed during inspection.

**R7 · 2025-09-11 · Encounter** · linked to R3

Nursing check · Registered nurse · finished

**R8 · 2025-09-15 · DocumentReference** · linked to R9

Office follow-up · Surgeon

> Only a small dry crust is visible where edges previously separated.

**R9 · 2025-09-15 · Encounter** · linked to R3

Office follow-up · Surgeon · finished

## A-c1536ca6 · Patient question

What did I try for headaches and why did I quit? Did the diary later show fewer headaches?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R8 · 2025-05-27 · Document**

> Plan to review a headache diary at the next appointment. The follow-up visit has not yet taken place.

**〔2〕 R6 · 2025-05-25 · Document**

> I used the tablet for one headache and stopped using it because the tight feeling worried me.

**〔3〕 R1 · 2025-05-14 · Document**

> Sumatriptan prescribed for recurrent headaches.

**〔4〕 R2 · 2025-05-14 · Encounter**

> Headache clinic · Specialist · finished

### Available chart

**R1 · 2025-05-14 · DocumentReference** · linked to R2

Headache clinic · Specialist

> Sumatriptan prescribed for recurrent headaches.

**R2 · 2025-05-14 · Encounter**

Headache clinic · Specialist · finished

**R3 · 2025-05-14 · MedicationRequest** · linked to R2

Sumatriptan · Specialist · order · unknown

**R4 · 2025-05-21 · DocumentReference** · linked to R5

Prescription message · Pharmacist

> The pharmacy canceled a duplicate request for sumatriptan.

**R5 · 2025-05-21 · Encounter**

Prescription message · Pharmacist · finished

**R6 · 2025-05-25 · DocumentReference** · linked to R7

Portal message · Patient

> I used the tablet for one headache and stopped using it because the tight feeling worried me.

**R7 · 2025-05-25 · Encounter**

Portal message · Patient · finished

**R8 · 2025-05-27 · DocumentReference** · linked to R9

Neurology phone review · Specialist

> Plan to review a headache diary at the next appointment. The follow-up visit has not yet taken place.

**R9 · 2025-05-27 · Encounter**

Neurology phone review · Specialist · finished

## A-c7f2d49d · Procedure review

Reconstruct the hardware removal follow-up, keeping the old ankle operation and the current site separate. Was the reported warmth seen on exam?

### Returned answer

1. The patient's lateral right ankle scar has a draining stitch from the prior fracture operation. 〔1〕
2. Removal of fixation plate (completed) 〔5〕
3. Removed the fixation plate from the left ankle. 〔3〕
4. The left side feels warmer than yesterday near the new incision. 〔4〕
5. No warmth or drainage at the left ankle incision on exam. New clean dressing applied. 〔2〕

### Numbered evidence

**〔1〕 R1 · 2025-09-02 · Document**

> Lateral right ankle scar has a draining stitch from the prior fracture operation.

**〔2〕 R8 · 2025-11-12 · Document**

> No warmth or drainage at the left ankle incision on exam. New clean dressing applied.

**〔3〕 R4 · 2025-11-04 · Document**

> Removed the fixation plate from the left ankle.

**〔4〕 R6 · 2025-11-11 · Document**

> The left side feels warmer than yesterday near the new incision.

**〔5〕 R3 · 2025-09-02 · Procedure**

> Removal of fixation plate (completed)

### Available chart

**R1 · 2025-09-02 · DocumentReference** · linked to R2

Fracture follow-up · Surgeon

> Lateral right ankle scar has a draining stitch from the prior fracture operation.

**R2 · 2025-09-02 · Encounter**

Fracture follow-up · Surgeon · finished

**R3 · 2025-09-02 · Procedure** · linked to R2

Removal of fixation plate · Left ankle · Surgeon · completed

**R4 · 2025-11-04 · DocumentReference** · linked to R5

Hardware removal · Surgeon

> Removed the fixation plate from the left ankle.

**R5 · 2025-11-04 · Encounter** · linked to R3

Hardware removal · Surgeon · finished

**R6 · 2025-11-11 · DocumentReference** · linked to R7

Portal message · Patient

> The left side feels warmer than yesterday near the new incision.

**R7 · 2025-11-11 · Encounter** · linked to R3

Portal message · Patient · finished

**R8 · 2025-11-12 · DocumentReference** · linked to R9

Dressing clinic · Registered nurse

> No warmth or drainage at the left ankle incision on exam. New clean dressing applied.

**R9 · 2025-11-12 · Encounter** · linked to R3

Dressing clinic · Registered nurse · finished

## A-cac8dd45 · Patient question

What does the corrected phone note say about the tablets I tried for my elbow and why I stopped? What was still hard at therapy?

### Returned answer

1. Naproxen ordered for lateral elbow pain. 〔2〕
2. Elbow evaluation · Primary care physician · finished. 〔5〕
3. Patient took naproxen over the weekend. Correction to my earlier entry, patient stopped because of heartburn. 〔1〕
4. Follow-up phone call · Registered nurse · finished. 〔4〕
5. Patient still has discomfort when gripping a mug. Demonstrated a desk setup with forearm support. 〔3〕
6. Occupational therapy intake · Occupational therapist · finished. 〔6〕

### Numbered evidence

**〔1〕 R4 · 2025-08-19 · Document**

> Patient took naproxen over the weekend. Correction to my earlier entry, patient stopped because of heartburn.

**〔2〕 R1 · 2025-08-11 · Document**

> Naproxen ordered for lateral elbow pain.

**〔3〕 R6 · 2025-08-27 · Document**

> Patient still has discomfort when gripping a mug. Demonstrated a desk setup with forearm support.

**〔4〕 R5 · 2025-08-19 · Encounter**

> Follow-up phone call · Registered nurse · finished

**〔5〕 R2 · 2025-08-11 · Encounter**

> Elbow evaluation · Primary care physician · finished

**〔6〕 R7 · 2025-08-27 · Encounter**

> Occupational therapy intake · Occupational therapist · finished

### Available chart

**R1 · 2025-08-11 · DocumentReference** · linked to R2

Elbow evaluation · Primary care physician

> Naproxen ordered for lateral elbow pain.

**R2 · 2025-08-11 · Encounter**

Elbow evaluation · Primary care physician · finished

**R3 · 2025-08-11 · MedicationRequest** · linked to R2

Naproxen · Primary care physician · order · unknown

**R4 · 2025-08-19 · DocumentReference** · linked to R5

Follow-up phone call · Registered nurse

> Patient took naproxen over the weekend. Correction to my earlier entry, patient stopped because of heartburn.

**R5 · 2025-08-19 · Encounter**

Follow-up phone call · Registered nurse · finished

**R6 · 2025-08-27 · DocumentReference** · linked to R7

Occupational therapy intake · Occupational therapist

> Patient still has discomfort when gripping a mug. Demonstrated a desk setup with forearm support.

**R7 · 2025-08-27 · Encounter**

Occupational therapy intake · Occupational therapist · finished

## A-cba97160 · Procedure review

After lumpectomy, can we tell whether the later wetness came from the incision or the drain? Separate the patient report from observed output.

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-12-03 · Document**

> Left breast lumpectomy completed with a drain in place.

**〔2〕 R6 · 2025-12-09 · Document**

> I saw moisture on my shirt overnight but cannot tell if it came from the tube or the cut.

**〔3〕 R4 · 2025-12-05 · Document**

> Bulb contains clear fluid at discharge review. Drain log provided to patient.

**〔4〕 R3 · 2025-12-03 · Procedure**

> Breast lumpectomy (completed)

### Available chart

**R1 · 2025-12-03 · DocumentReference** · linked to R2

Recovery handoff · Operating room nurse

> Left breast lumpectomy completed with a drain in place.

**R2 · 2025-12-03 · Encounter**

Recovery handoff · Operating room nurse · finished

**R3 · 2025-12-03 · Procedure** · linked to R2

Breast lumpectomy · Left breast · Surgeon · completed

**R4 · 2025-12-05 · DocumentReference** · linked to R5

Drain review · Registered nurse

> Bulb contains clear fluid at discharge review. Drain log provided to patient.

**R5 · 2025-12-05 · Encounter** · linked to R3

Drain review · Registered nurse · finished

**R6 · 2025-12-09 · DocumentReference** · linked to R7

Portal message · Patient

> I saw moisture on my shirt overnight but cannot tell if it came from the tube or the cut.

**R7 · 2025-12-09 · Encounter** · linked to R3

Portal message · Patient · finished

## A-e228a529 · Patient question

Can you help me explain my bladder treatment history, including what I was prescribed, what I took, what got in the way and whether I still had symptoms?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R6 · 2025-03-16 · Document**

> Patient took the bladder tablets for nine nights. Says the dry mouth made speaking at the front desk difficult, so they stopped the tablets.

**〔2〕 R1 · 2025-03-04 · Document**

> I prescribed oxybutynin for urinary urgency. Patient works nights at a hotel.

**〔3〕 R4 · 2025-03-07 · Document**

> Patient uses lubricating drops for dry eyes during night shifts. A sister had difficulty swallowing a different bladder tablet.

**〔4〕 R11 · 2025-04-05 · Document**

> I never started mirabegron because my share of the bill was too high. I still have to hurry to the bathroom at work.

**〔5〕 R2 · 2025-03-04 · Encounter**

> Bladder clinic · Primary care physician · finished

### Available chart

**R1 · 2025-03-04 · DocumentReference** · linked to R2

Bladder clinic · Primary care physician

> I prescribed oxybutynin for urinary urgency. Patient works nights at a hotel.

**R2 · 2025-03-04 · Encounter**

Bladder clinic · Primary care physician · finished

**R3 · 2025-03-04 · MedicationRequest** · linked to R2

Oxybutynin · Primary care physician · order · unknown

**R4 · 2025-03-07 · DocumentReference** · linked to R5

Pharmacy consultation · Pharmacist

> Patient uses lubricating drops for dry eyes during night shifts. A sister had difficulty swallowing a different bladder tablet.

**R5 · 2025-03-07 · Encounter**

Pharmacy consultation · Pharmacist · finished

**R6 · 2025-03-16 · DocumentReference** · linked to R7

Telephone check · Registered nurse

> Patient took the bladder tablets for nine nights. Says the dry mouth made speaking at the front desk difficult, so they stopped the tablets.

**R7 · 2025-03-16 · Encounter**

Telephone check · Registered nurse · finished

**R8 · 2025-03-23 · DocumentReference** · linked to R9

Urology consultation · Specialist

> Mirabegron ordered as an alternative.

**R9 · 2025-03-23 · Encounter**

Urology consultation · Specialist · finished

**R10 · 2025-03-23 · MedicationRequest** · linked to R9

Mirabegron · Specialist · order · unknown

**R11 · 2025-04-05 · DocumentReference** · linked to R12

Portal message · Patient

> I never started mirabegron because my share of the bill was too high. I still have to hurry to the bathroom at work.

**R12 · 2025-04-05 · Encounter**

Portal message · Patient · finished

## A-e8dbcac3 · Patient question

Did I take the reflux prescription, why did I stop, and did the burning improve? What can you verify?

### Returned answer

1. Omeprazole was ordered for upper abdominal burning. 〔1〕
2. Reflux visit · Primary care physician · finished 〔2〕

### Numbered evidence

**〔1〕 R1 · 2025-07-20 · Document**

> Omeprazole was ordered for upper abdominal burning.

**〔2〕 R2 · 2025-07-20 · Encounter**

> Reflux visit · Primary care physician · finished

### Available chart

**R1 · 2025-07-20 · DocumentReference** · linked to R2

Reflux visit · Primary care physician

> Omeprazole was ordered for upper abdominal burning.

**R2 · 2025-07-20 · Encounter**

Reflux visit · Primary care physician · finished

**R3 · 2025-07-20 · MedicationRequest** · linked to R2

Omeprazole · Primary care physician · order · unknown

**R4 · 2025-07-24 · DocumentReference** · linked to R5

Pharmacy outreach · Pharmacist

> The dispensing pharmacy reports the package was collected.

**R5 · 2025-07-24 · Encounter**

Pharmacy outreach · Pharmacist · finished

**R6 · 2025-08-07 · DocumentReference** · linked to R7

Telephone outreach · Registered nurse

> Left voicemail requesting an update on symptoms and medication use. Another call is planned for next week.

**R7 · 2025-08-07 · Encounter**

Telephone outreach · Registered nurse · finished

## A-f60e1ef1 · Procedure review

What changed around the neck incision after lobectomy, according to the patient, the nurse and the surgeon?

### Returned answer

No accepted answer available.

### Numbered evidence

**〔1〕 R1 · 2025-05-06 · Document**

> Patient left the operating room after thyroid lobectomy with a closed anterior neck incision.

**〔2〕 R8 · 2025-05-15 · Document**

> Previously pink strip of skin has faded and the neck incision remains closed.

**〔3〕 R6 · 2025-05-09 · Document**

> Linear pink area follows the outline of the adhesive on the neck. Incision itself has no drainage.

**〔4〕 R4 · 2025-05-08 · Document**

> The strip across my neck has started to curl and the skin under it itches.

**〔5〕 R3 · 2025-05-06 · Procedure**

> Thyroid lobectomy (completed)

### Available chart

**R1 · 2025-05-06 · DocumentReference** · linked to R2

Surgical handoff · Operating room nurse

> Patient left the operating room after thyroid lobectomy with a closed anterior neck incision.

**R2 · 2025-05-06 · Encounter**

Surgical handoff · Operating room nurse · finished

**R3 · 2025-05-06 · Procedure** · linked to R2

Thyroid lobectomy · Anterior neck · Surgeon · completed

**R4 · 2025-05-08 · DocumentReference** · linked to R5

Patient portal message · Patient

> The strip across my neck has started to curl and the skin under it itches.

**R5 · 2025-05-08 · Encounter** · linked to R3

Patient portal message · Patient · finished

**R6 · 2025-05-09 · DocumentReference** · linked to R7

Dressing review · Registered nurse

> Linear pink area follows the outline of the adhesive on the neck. Incision itself has no drainage.

**R7 · 2025-05-09 · Encounter** · linked to R3

Dressing review · Registered nurse · finished

**R8 · 2025-05-15 · DocumentReference** · linked to R9

Surgical follow-up · Surgeon

> Previously pink strip of skin has faded and the neck incision remains closed.

**R9 · 2025-05-15 · Encounter** · linked to R3

Surgical follow-up · Surgeon · finished
