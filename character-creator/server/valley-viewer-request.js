function handler(event) {
  var request = event.request;
  if (request.uri === '/valley' || request.uri === '/valley/valley.html') {
    var query = [];
    var fields = request.querystring || {};
    var names = Object.keys(fields);
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      var field = fields[name];
      var values = field.multiValue || [field];
      for (var j = 0; j < values.length; j++) {
        query.push(name + '=' + values[j].value);
      }
    }
    return {
      statusCode: 308,
      statusDescription: 'Permanent Redirect',
      headers: {location: {value: '/valley/' + (query.length ? '?' + query.join('&') : '')}}
    };
  }
  if (request.uri === '/valley/') request.uri = '/valley/valley.html';
  return request;
}
