-- 021 게시판: 같은 가계부만 읽고 쓰기, 남의 글·의견 수정·삭제 불가, 바꿀 수 있는 칸, 글자 수, 함께 지우기
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create temp table out(n serial, name text, ok bool, detail text);
grant all on out to authenticated, anon; grant usage on sequence out_n_seq to authenticated, anon;
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;
-- 기대한 오류(SQLSTATE)로 거절되는지
create or replace function pg_temp.rejects(name text, q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then perform pg_temp.chk(name, sqlstate = want, sqlstate || ' ' || sqlerrm); return; end;
  perform pg_temp.chk(name, false, '거절되지 않음');
end $$;

-- 여러 번 실행해도 안전
\i :migration
\i :mig022
-- A 가계부에 B 참여, C 는 혼자
insert into ledger_members(user_id, ledger_id) values (:'B', :'A');

select pg_temp.as_user(:'A');
insert into board_posts(id, user_id, author_name, title, body, created_at, updated_at) values ('pa', :'A', '엄마', '여행지', '어디로 갈까?', '2000-01-01', '2000-01-01');
select pg_temp.chk('1. 쓴 시각은 서버가 정함', (select created_at > now() - interval '1 hour' and updated_at is null and author = auth.uid() from board_posts where id = 'pa'));
reset role;

select pg_temp.as_user(:'B');
select pg_temp.chk('2. 참여자 B도 A의 글을 봄', (select count(*) from board_posts) = 1);
insert into board_posts(id, user_id, author_name, title) values ('pb', :'A', '밥', 'B의 글');
insert into board_comments(id, user_id, post_id, author_name, body) values ('cb', :'A', 'pa', '밥', '바다!');
select pg_temp.chk('3. B가 글과 의견을 씀', (select count(*) from board_posts) = 2 and (select count(*) from board_comments) = 1);
update board_posts set title = '바꿈' where id = 'pa';
select pg_temp.chk('4. 남의 글은 못 고침', (select title from board_posts where id = 'pa') = '여행지');
delete from board_posts where id = 'pa';
select pg_temp.chk('5. 남의 글은 못 지움', exists (select 1 from board_posts where id = 'pa'));
select pg_temp.rejects('6. 다른 계정으로 글 못 씀', format('insert into board_posts(id,user_id,author,author_name,title) values (%L,%L,%L,%L,%L)', 'x1', :'A', :'A', '엄마', '사칭'), '42501');
select pg_temp.rejects('7. 다른 계정으로 의견 못 씀', format('insert into board_comments(id,user_id,post_id,author,author_name,body) values (%L,%L,%L,%L,%L,%L)', 'x2', :'A', 'pa', :'A', '엄마', '사칭'), '42501');
select pg_temp.rejects('8. 참여 중엔 내 원래 가계부에 못 씀', format('insert into board_posts(id,user_id,author_name,title) values (%L,%L,%L,%L)', 'x3', :'B', '밥', '글'), '42501');
update board_posts set title = 'B의 글(고침)', body = '내용' where id = 'pb';
select pg_temp.chk('9. 내 글은 고칠 수 있고 고친 시각이 남음', (select title = 'B의 글(고침)' and updated_at is not null from board_posts where id = 'pb'));
update board_comments set body = '산!' where id = 'cb';
select pg_temp.chk('10. 내 의견은 고칠 수 있음', (select body = '산!' and updated_at is not null from board_comments where id = 'cb'));
select pg_temp.rejects('11. 글쓴이는 못 바꿈', format('update board_posts set author = %L where id = %L', :'A', 'pb'), '42501');
select pg_temp.rejects('12. 이름 칸은 못 바꿈', 'update board_posts set author_name = ''엄마'' where id = ''pb''', '42501');
select pg_temp.rejects('13. 쓴 시각은 못 바꿈', 'update board_posts set created_at = now() where id = ''pb''', '42501');
select pg_temp.rejects('14. 의견을 다른 글로 못 옮김', 'update board_comments set post_id = ''pb'' where id = ''cb''', '42501');
select pg_temp.rejects('15. 의견의 글쓴이는 못 바꿈', format('update board_comments set author = %L where id = %L', :'A', 'cb'), '42501');
select pg_temp.rejects('15-1. 쓴 기기는 못 바꿈 (글)', 'update board_posts set device_id = ''d'' where id = ''pb''', '42501');
select pg_temp.rejects('15-2. 쓴 기기는 못 바꿈 (의견)', 'update board_comments set device_id = ''d'' where id = ''cb''', '42501');
insert into board_posts(id, user_id, author_name, title, device_id) values ('pd', :'A', '밥', '기기', 'dev-b');
insert into board_comments(id, user_id, post_id, author_name, body, device_id) values ('cd', :'A', 'pd', '밥', '기기', 'dev-b');
select pg_temp.chk('15-3. 쓴 기기가 저장됨, 없어도 됨', (select device_id from board_posts where id = 'pd') = 'dev-b' and (select device_id from board_comments where id = 'cd') = 'dev-b' and (select device_id is null from board_posts where id = 'pb'));
select pg_temp.rejects('15-4. 기기 ID 64자 초과 거절', format('insert into board_posts(id,user_id,author_name,title,device_id) values (%L,%L,%L,%L,repeat(%L,65))', 'x8', :'A', '밥', '글', 'd'), '23514');
delete from board_posts where id = 'pd';
select pg_temp.rejects('16. 빈 제목 거절', 'update board_posts set title = ''   '' where id = ''pb''', '23514');
select pg_temp.rejects('17. 제목 60자 초과 거절', 'update board_posts set title = repeat(''가'', 61) where id = ''pb''', '23514');
select pg_temp.rejects('18. 내용 2000자 초과 거절', 'update board_posts set body = repeat(''가'', 2001) where id = ''pb''', '23514');
select pg_temp.rejects('19. 빈 의견 거절', 'update board_comments set body = ''  '' where id = ''cb''', '23514');
select pg_temp.rejects('20. 의견 500자 초과 거절', 'update board_comments set body = repeat(''가'', 501) where id = ''cb''', '23514');
select pg_temp.rejects('21. 없는 글에는 의견 못 씀', format('insert into board_comments(id,user_id,post_id,author_name,body) values (%L,%L,%L,%L,%L)', 'x4', :'A', 'none', '밥', 'x'), '23503');
update board_posts set title = repeat('가', 60), body = repeat('나', 2000) where id = 'pb';
select pg_temp.chk('22. 제목 60자·내용 2000자까지 됨', (select char_length(title) = 60 and char_length(body) = 2000 from board_posts where id = 'pb'));
reset role;

select pg_temp.as_user(:'A');
update board_comments set body = '바꿈' where id = 'cb';
select pg_temp.chk('23. 가계부 주인도 남의 의견은 못 고침', (select body from board_comments where id = 'cb') = '산!');
delete from board_comments where id = 'cb';
select pg_temp.chk('24. 가계부 주인도 남의 의견은 못 지움', exists (select 1 from board_comments where id = 'cb'));
reset role;

-- 다른 가계부 C
select pg_temp.as_user(:'C');
select pg_temp.chk('25. 다른 가계부 사람은 글·의견 안 보임', (select count(*) from board_posts) = 0 and (select count(*) from board_comments) = 0);
select pg_temp.rejects('26. 다른 가계부에 글 못 씀', format('insert into board_posts(id,user_id,author_name,title) values (%L,%L,%L,%L)', 'x5', :'A', '캐롤', '글'), '42501');
select pg_temp.rejects('27. 다른 가계부에 의견 못 씀', format('insert into board_comments(id,user_id,post_id,author_name,body) values (%L,%L,%L,%L,%L)', 'x6', :'A', 'pa', '캐롤', 'x'), '42501');
-- 내 가계부 줄로 남의 가계부 글에 의견을 다는 것도 막힘 (가계부까지 함께 참조)
select pg_temp.rejects('28. 내 가계부 의견으로 남의 글에 못 닮', format('insert into board_comments(id,user_id,post_id,author_name,body) values (%L,%L,%L,%L,%L)', 'x7', :'C', 'pa', '캐롤', 'x'), '23503');
delete from board_posts;
delete from board_comments;
reset role;
select pg_temp.chk('29. 다른 가계부 글·의견은 못 지움', (select count(*) from board_posts) = 2 and (select count(*) from board_comments) = 1);

-- 로그인 없이
select set_config('request.jwt.claim.sub', '', false); set role anon;
select pg_temp.rejects('30. 로그인 없이 글 읽기 불가', 'select 1 from public.board_posts', '42501');
select pg_temp.rejects('31. 로그인 없이 의견 읽기 불가', 'select 1 from public.board_comments', '42501');
reset role;

-- 나간 사람은 더 못 보고 못 고침, 쓴 글은 남음
delete from ledger_members where user_id = :'B';
select pg_temp.as_user(:'B');
select pg_temp.chk('32. 나간 뒤엔 안 보임', (select count(*) from board_posts) = 0);
update board_posts set title = '나간 뒤 수정' where id = 'pb';
reset role;
select pg_temp.chk('33. 나간 뒤엔 내가 쓴 글도 못 고침', (select title from board_posts where id = 'pb') = repeat('가', 60));
insert into ledger_members(user_id, ledger_id) values (:'B', :'A');

-- 글을 지우면 다른 사람의 의견도 함께
select pg_temp.as_user(:'A');
delete from board_posts where id = 'pa';
select pg_temp.chk('34. 내 글을 지우면 달린 의견도 지워짐', not exists (select 1 from board_posts where id = 'pa') and (select count(*) from board_comments) = 0);
insert into board_comments(id, user_id, post_id, author_name, body) values ('ca', :'A', 'pb', '엄마', '좋아');
delete from board_comments where id = 'ca';
select pg_temp.chk('35. 내 의견은 지울 수 있음', (select count(*) from board_comments) = 0);
reset role;

select pg_temp.chk('36. 실시간에 두 테이블 포함', (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('board_posts', 'board_comments')) = 2);

-- 회원 탈퇴: 쓴 글·의견이 함께 지워짐
delete from auth.users where id = :'B';
select pg_temp.chk('37. 탈퇴하면 쓴 글이 지워짐', (select count(*) from board_posts) = 0);

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,120) from out order by n;
