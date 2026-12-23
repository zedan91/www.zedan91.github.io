// The answer key stays on the server. IDs and translations are identical for both languages.
export const QUIZ_POLICY = 'azobss-rewards-quiz-v1794';
const questions = [
  {id:'q1',ms:'Antara berikut, yang manakah digunakan untuk menyimpan fail secara kekal dalam PC?',en:'Which component is used for persistent file storage in a PC?',choices:[['RAM','RAM'],['SSD','SSD'],['Kipas','Fan'],['Monitor','Monitor']],answer:1},
  {id:'q2',ms:'Apakah tindakan terbaik sebelum membuka pautan e-mel daripada penghantar yang tidak dikenali?',en:'What is the best action before opening an email link from an unknown sender?',choices:[['Buka segera','Open immediately'],['Kongsi kata laluan','Share your password'],['Semak kesahihan penghantar dan pautan','Verify the sender and link'],['Matikan kemas kini keselamatan','Disable security updates']],answer:2},
  {id:'q3',ms:'Komponen manakah membekalkan kuasa kepada komponen PC?',en:'Which component supplies power to PC components?',choices:[['Papan kekunci','Keyboard'],['SSD','SSD'],['RAM','RAM'],['PSU','PSU']],answer:3},
  {id:'q4',ms:'Apakah amalan yang membantu melindungi fail penting jika storan utama rosak?',en:'What practice helps protect important files if primary storage fails?',choices:[['Sediakan salinan sandaran berasingan','Keep a separate backup'],['Padam semua salinan','Delete every copy'],['Tutup monitor','Turn off the monitor'],['Tukar warna casing','Change the case colour']],answer:0},
  {id:'q5',ms:'Apakah fungsi utama penyejuk CPU?',en:'What is the main function of a CPU cooler?',choices:[['Tambah ruang SSD','Increase SSD capacity'],['Kurangkan suhu pemproses','Reduce processor temperature'],['Tingkatkan saiz skrin','Increase screen size'],['Simpan kata laluan','Store passwords']],answer:1}
];
export const QUIZ_TOTAL=questions.length;
export const quizQuestions=()=>questions.map(({id,ms,en,choices})=>({id,ms,en,choices:choices.map(([ms,en],index)=>({id:String(index),ms,en}))}));
export function gradeQuiz(answers){
  if(!answers || typeof answers!=='object' || Array.isArray(answers) ||
    Object.keys(answers).length!==QUIZ_TOTAL ||
    questions.some(q=>!Object.hasOwn(answers,q.id)||typeof answers[q.id]!=='string'||!/^[0-3]$/.test(answers[q.id])))return null;
  return questions.reduce((score,q)=>score+Number(answers[q.id]===String(q.answer)),0);
}

