// Only the authenticated owner may request or check a daily restart.
// Authorization and queue insertion are enforced server-side.
export async function requestDailyRestart(client) {
  const {data,error}=await client.rpc('oguri_request_dailies_restart');
  if(error)throw error;
  if(data!==true)throw new Error('Reinício não confirmado.');
  return true;
}

export async function getDailyRestartPending(client) {
  const {data,error}=await client.rpc('oguri_dailies_restart_pending');
  if(error)throw error;
  return data===true;
}
