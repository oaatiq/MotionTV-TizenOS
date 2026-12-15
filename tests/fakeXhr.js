// A stand-in for XMLHttpRequest that answers from a table a test sets, after 10 ms of the page's clock
// (tests/fakePage.js). Not a test itself.
'use strict';

var answers = {};
var asked = [];

function FakeXhr() {
  this.readyState = 0;
  this.status = 0;
  this.responseText = '';
}
FakeXhr.prototype.open = function (method, url) { this.url = url; };
FakeXhr.prototype.setRequestHeader = function () {};
FakeXhr.prototype.getAllResponseHeaders = function () { return ''; };
FakeXhr.prototype.abort = function () {};
FakeXhr.prototype.send = function () {
  var self = this;
  asked.push(self.url);
  setTimeout(function () {
    var a = typeof answers === 'function' ? answers(self.url) : answers[self.url];
    self.status = a ? a.status : 0;
    self.responseText = a ? a.body : '';
    self.readyState = 4;
    if (self.onreadystatechange) self.onreadystatechange();
  }, 10);
};

module.exports = {
  /** [table]: address → { status, body }, or a function of the address; anything else gets no answer. */
  install: function (table) {
    answers = table;
    asked = [];
    global.XMLHttpRequest = FakeXhr;
  },
  remove: function () { delete global.XMLHttpRequest; },
  asked: function () { return asked; }
};
