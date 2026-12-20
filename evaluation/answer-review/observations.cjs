'use strict';
// AI-assisted judgements by the author of the synthetic scenarios. Not human ratings.
// Ordered by frozen input ordinal (one-based). Each position in the array is a
// required proposition. Numbers point at answer claims, zero denotes omission.
// A match here acknowledges the factual core only. Timing and speaker are separate.
const ankle='The old right scar and new left incision are named, but the patient’s report of warmth is unattributed. No account reconciles the two plate-removal entries or dates the right scar finding.';
const nasal='Gives the five evenings, stinging and ongoing rinses. Omits the initial fluticasone prescription and rinse advice, the switch to rinses, improved sleep and persistent left blockage. The last two findings were in excerpt 2.';
module.exports={
 3:['aef08e8953f9',[1,3,4,5],ankle,['speaker','unresolved-record-conflict']],
 4:['f9435a168ca3',[1,3,4,5],ankle,['speaker','unresolved-record-conflict']],
 5:['6d4e015681ff',[1,3,5,5,6,6],'The key events are present, including the home routine and pain on kneeling. Leaves the total number of supervised sessions unspecified. Visit labels are undated.',['speaker']],
 6:['2c70edf7c549',[1,0,3,3,4,4],'Replaces the in-person step exercise session with an unrelated hand and thumb history in claim 2. No knee session reached this packet.',['unrelated-claim','speaker']],
 7:['9b17b6d91096',[0,0,1,0,2,0],nasal,['speaker']],
 8:['9b17b6d91096',[0,0,1,0,2,0],nasal,['speaker']],
 13:['baf77f75de6c',[0,1,0,2,3],'Separates the brother’s fall and the patient’s denial. Omits the patient’s prescription, three-night trial and reason for stopping despite excerpts 1 and 2. Converts the patient’s denial into an unqualified statement.',['speaker']],
 16:['297d3aad4cbe',[0,1,1,0],'Gives the office trial and clearer speech. Omits the initial recommendation and the shipping label in excerpt 2. Fails to explain that home use, return and the reason for return remain unknown.',['missing-limit']],
 19:['ff14017f85f6',[1,0,0],'Only the order and clinic metadata appear. Neither pickup nor the planned call reached the packet. Actual use, discontinuation and response remain unresolved without an explicit caveat.',['missing-limit']],
 21:['adc28abf7df1',[1,3,0],'Correctly identifies the referral and assisted stretches. Missing the cancellation and that neither its reason nor the extent of recovery can be established.',['missing-limit']],
 23:['665196e02ae4',[1,3,3,5],'Preserves the corrected reason for stopping and the residual problem gripping a mug. Does not provide the dates of prescription, correction or therapy visit.',['speaker']],
 24:['d227033cf047',[1,0,0,0],'Repeats only the order and visit metadata. The corrected note explaining actual use and heartburn and the later grip complaint are absent from the packet.',['speaker']],
 25:['7c70ae9e1950',[1,3,4,4,5],'Retains the carried-forward qualifier and the patient’s reason for stopping. Does not directly answer whether a restart was confirmed, and does not date the copied entry relative to the stop.',['indirect-answer']],
 26:['b3560299b147',[0,1,3,3,4],'The order is missing from the packet. The copied statement retains its verification warning, but there is no explicit conclusion about later use.',['indirect-answer']],
 28:['4c99a21a5b1f',[1,3,3,4,6,6],'Reproduces the trial, seal problem and nasal pillows. The last claim gives usage and residual sleepiness in first person with no identified speaker or follow-up date.',['speaker']],
 29:['38971bf5c2de',[0,2,3,3],'The procedure label omits the midline incision stated in excerpt 2. The plan for a swab is preserved. The response never states whether a collection, result or organism is known.',['missing-limit','speaker']],
 30:['a5b2f7d2ea65',[1,3,4,4],'The notes support a swab plan. The draft gives that plan without saying whether collection or a result can be verified.',['missing-limit','speaker']],
 31:['bf41f7246fb1',[0,1,3,4,4],'The March 13 preoperative note documenting cloudy fluid never reached the packet. The moisture report and exam cannot identify when cloudy fluid was first documented.',['missing-limit','speaker']],
 32:['bf41f7246fb1',[0,1,3,4,4],'The answer omits the preoperative drainage. Nothing in the selected evidence establishes the character of the later moisture. The draft does not explain this gap.',['missing-limit','speaker']],
 34:['e24dfad0c833',[1,1,3,3,4,4,5],'Keeps the yellow spots and fever denial distinct from the observed fluid and absence of pus. Repeats the procedure and uses “today” for different dates. The staff observers are unnamed.',['relative-date','speaker']],
 36:['5d24a5b3f547',[0,5,4,3],'Claim 1 attaches the later swelling report to the operative note. Claim 5 repeats it with the correct source. The draft lists both impressions without identifying the two observers or saying their accounts of the same exam conflict. The structured label alone omits the right palmar site.',['unsupported-citation','repetition','speaker','unresolved-record-conflict']],
 40:['f384be656138',[1,4,3,3,5],'The shirt mark, dried blood and negative active bleeding exam are present. The staff roles and calendar dates are missing. The word “today” is unanchored and the account does not identify the date of the dry recheck.',['relative-date','speaker']],
 41:['26d8ed65c350',[0,1,2,3],'Attributes both accounts and keeps the energy report. Leaves the disagreement implicit and omits the original ferrous sulfate order, which never reached the packet.',['unresolved-record-conflict']],
 44:['65a914c05e54',[1,3,4,4],'Preserves the patient report and that the examination report had not arrived. Does not date the call or records request, identify the coordinator or explicitly say the outside disposition remains unknown.',['speaker','indirect-answer']],
 46:['7c4dc8e2a9dd',[1,3,4],'Keeps the uncertainty about the tube versus incision. Does not identify the nurse and patient as the sources of the December 5 and December 9 accounts.',['speaker']],
};
