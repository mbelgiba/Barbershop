const env=process.env;
export async function sendSms(phone,message){
  if(env.SMS_PROVIDER==='smsc'){
    const url=new URL('https://smsc.kz/sys/send.php');url.search=new URLSearchParams({login:env.SMSC_LOGIN||'',psw:env.SMSC_PASSWORD||'',phones:phone,mes:message,fmt:'3',charset:'utf-8'});const r=await fetch(url);if(!r.ok)throw Error('SMSC не принял запрос');return {provider:'smsc',response:await r.json()};
  }
  if(env.SMS_PROVIDER==='mobizon'){
    const r=await fetch('https://api.mobizon.kz/service/message/sendsmsmessage',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({apiKey:env.MOBIZON_API_KEY||'',recipient:phone,text:message})});if(!r.ok)throw Error('Mobizon не принял запрос');return {provider:'mobizon',response:await r.json()};
  }
  console.info(`[SMS mock] ${phone}: ${message}`);return {provider:'mock'};
}
export async function sendWhatsApp(phone,message){
  if(!env.WHATSAPP_API_URL)return {provider:'mock'};
  const r=await fetch(env.WHATSAPP_API_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${env.WHATSAPP_API_TOKEN||''}`},body:JSON.stringify({phone,message})});if(!r.ok)throw Error('WhatsApp API не принял запрос');return {provider:'whatsapp'};
}
