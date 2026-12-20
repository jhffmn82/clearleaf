// Preserve previously shared chart links. Never forward a query or unrecognized hash.
const chart = ['#treatment','#atlas','#infection'].includes(location.hash) ? '#sample/'+location.hash.slice(1) : '';
location.replace('./'+chart);
