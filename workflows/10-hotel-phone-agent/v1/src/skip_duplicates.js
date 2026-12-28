// Retell repeats the event when it gets no answer in 10 seconds: one e-mail per call.
const data = $getWorkflowStaticData('global');
const seen = Array.isArray(data.calls) ? data.calls : [];
const { call_id } = $('Check & Route').first().json;
if (seen.includes(call_id)) return [];
data.calls = [...seen, call_id].slice(-200);
return $('Check & Route').all();
