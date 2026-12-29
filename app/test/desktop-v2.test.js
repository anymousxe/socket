
import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopProfiles,profiles,serializeProfiles,backup,imported,fresh} from '../core/profiles.js';
import {bookmarksHTML} from '../ui-desktop/collections.js';


test('migrates the old desktop, preserving the active day and independent profile settings',()=>{
 const old=fresh('Local').store;
 old.newTab({url:'https://example.org/'});
 old.toggleBookmark('https://example.org/','Example');
 const day=new Date().toDateString();
 const book=desktopProfiles(old.serialize(),'{"side":321,"rail":true,"ratio":0.61,"chain":true,"clock":true}',JSON.stringify({day,used:{'example.org':42},extra:{'example.org':5}}));
 book.list.push(fresh('Study'));
 const saved=serializeProfiles(book);
 const [a,b]=desktopProfiles(saved,'{"side":201}','{}').list;
 assert.equal(a.store.node().url,'https://example.org/');
 assert.equal(a.store.state.bookmarks[0].title,'Example');
 assert.deepEqual(a.desktop,{side:321,rail:true,ratio:.61,clock:true,chain:true,bar:false});
 assert.equal(a.burn.used['example.org'],42);assert.equal(a.burn.extra['example.org'],5);
 assert.equal(b.desktop.side,272);assert.equal(b.store.state.bookmarks.length,0);
 assert.deepEqual(imported(backup(a)).desktop,a.desktop);
});
test('bad legacy and profile values cannot alter geometry or insert counters',()=>{
 const b=desktopProfiles(null,'{"side":-99,"chain":"true","ratio":"bad","bar":1}','bad');
 assert.deepEqual(b.list[0].desktop,{side:200,ratio:.5,chain:false,rail:false,clock:false,bar:false});
 const p=profiles('{"version":2,"profiles":[{"desktop":{"side":9000},"burn":{"used":{"evil":-99}}}]}').list[0];
 assert.equal(p.desktop.side,420);assert.deepEqual(p.burn.used,{});
});
test('bookmark HTML keeps folder, link and name as escaped data',()=>{
 const html=bookmarksHTML([{folder:'<script>',title:'<img onerror="foo">',url:'https://example.org/?a=1&b=2'}]);
 assert.match(html,/&lt;script&gt;/);assert.match(html,/&amp;b=2/);assert.doesNotMatch(html,/<img|<script/);
});
