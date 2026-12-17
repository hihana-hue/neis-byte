package kr.co.marihome.riverwidget;
import org.junit.Test;
import static org.junit.Assert.*;
public class ScheduleLabelsTest {
 @Test public void invoiceRoundUsesServerValueWithoutInventingFourLessonCycle(){assertEquals("3/5",ScheduleLabels.roundLabel("3/5"));assertEquals("3회",ScheduleLabels.roundLabel("3회"));assertEquals("3회",ScheduleLabels.roundLabel("3"));assertEquals("12회",ScheduleLabels.roundLabel("12"));assertEquals("3회",ScheduleLabels.invoiceRound("과학","회차 미확정",3,0));assertEquals("3/5",ScheduleLabels.invoiceRound("과학","회차 미확정",3,5));assertEquals("3회",ScheduleLabels.invoiceRound("과학","3회",3,0));assertEquals("미확정",ScheduleLabels.invoiceRound("과학","회차 미확정",0,0));assertEquals("미확정",ScheduleLabels.roundLabel("회차 미확정"));assertEquals("",ScheduleLabels.roundLabel(""));assertEquals("",ScheduleLabels.roundLabel(null));}
 @Test public void actualTitleWinsOverSubjectAndCategory(){assertEquals("친구와 점심",ScheduleLabels.title("친구와 점심","약속"));assertEquals("과학",ScheduleLabels.title("과학","학원 · 수학"));assertEquals("TEEN",ScheduleLabels.title("TEEN","교회"));}
 @Test public void fallbackOmitsCategoryAndDoesNotRenameCustomTitles(){assertEquals("서예",ScheduleLabels.title("","학원 · 서예"));assertEquals("과학 28일 보강 2th",ScheduleLabels.title("과학 28일 보강 2th","과학"));}
 @Test public void academySubjectStaysAboveLessonAndRound(){assertEquals("과학",ScheduleLabels.heading("과학 수업","과학",true));assertEquals("수업 2/4",ScheduleLabels.detail("과학 수업","과학","수업","2/4",true));assertEquals("클리닉",ScheduleLabels.detail("과학","과학","클리닉","(클)",true));assertEquals("운동",ScheduleLabels.heading("운동","운동",true));}
 @Test public void customTitlesArePreservedWithoutRepeatingGeneratedTitles(){assertEquals("과학 4일 보강 3/4",ScheduleLabels.detail("과학 4일 보강","과학","수업","3/4",true));assertEquals("친구와 점심",ScheduleLabels.heading("친구와 점심","약속",false));assertEquals("",ScheduleLabels.detail("친구와 점심","약속","수업","1/4",false));assertEquals("클리닉",ScheduleLabels.detail("과학 클리닉","학원 · 과학","클리닉","1/4",true));}
 @Test public void nonAcademyCategoriesUseTheSameSecondLine(){
  assertEquals("교회",ScheduleLabels.detail("TEEN 수업","교회","수업","","교회"));
  assertEquals("TEEN",ScheduleLabels.detail("TEEN 수업","TEEN","수업","","교회"));
  assertEquals("Teen",ScheduleLabels.detail("Teen","Teen","수업","",""));
  assertEquals("schedule",ScheduleLabels.detail("미용실","schedule","수업","","기타"));
  assertEquals("개인 일정",ScheduleLabels.detail("병원","개인 일정","수업","",""));
  assertEquals("약속",ScheduleLabels.detail("미용실","약속","수업","","약속"));
  assertEquals("기타",ScheduleLabels.detail("개인일정","기타","수업","","기타"));
  assertEquals("수업 3/5",ScheduleLabels.detail("바디PT 수업","바디PT","수업","3/5","학원"));
  assertEquals("클리닉",ScheduleLabels.detail("과학 클리닉","과학","클리닉","","학원"));
 }
 @Test public void makeupUsesTitleInsteadOfRepeatingLessonType(){assertEquals("7일 보강",ScheduleLabels.detail("7일 보강","바디PT","수업","","학원"));assertEquals("7일 보강 3/5",ScheduleLabels.detail("7일 보강","바디PT","수업","3/5","학원"));assertEquals("클리닉",ScheduleLabels.detail("바디PT 클리닉","바디PT","클리닉","","학원"));}
 @Test public void renamedNotionOptionsAreNeverTranslatedOrReplaced(){
  assertEquals("Schedule",ScheduleLabels.detail("미용실","Schedule","수업","","기타"));
  assertEquals("Personal",ScheduleLabels.detail("미용실","Personal","수업","","기타"));
  assertEquals("개인일정",ScheduleLabels.detail("병원","개인일정","수업","","기타"));
  assertEquals("교회모임",ScheduleLabels.detail("TEEN 수업","교회모임","수업","","교회"));
 }
}
