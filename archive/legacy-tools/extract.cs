using System;
using System.IO;
using System.Runtime.InteropServices;
public class Extract {
[DllImport("msi.dll",CharSet=CharSet.Unicode)]static extern int MsiOpenDatabase(string p,IntPtr m,out uint h);
[DllImport("msi.dll",CharSet=CharSet.Unicode)]static extern int MsiDatabaseOpenView(uint h,string q,out uint v);
[DllImport("msi.dll")]static extern int MsiViewExecute(uint v,uint r);
[DllImport("msi.dll")]static extern int MsiViewFetch(uint v,out uint r);
[DllImport("msi.dll",CharSet=CharSet.Unicode)]static extern int MsiRecordGetString(uint r,uint f,System.Text.StringBuilder s,ref uint n);
[DllImport("msi.dll")]static extern int MsiRecordReadStream(uint r,uint f,byte[] b,ref uint n);
[DllImport("msi.dll")]static extern int MsiCloseHandle(uint h);
static string S(uint r,uint f){uint n=1024; var s=new System.Text.StringBuilder(1024);MsiRecordGetString(r,f,s,ref n);return s.ToString();}
public static void Run(string path,string dest){
 uint db,v,r; if(MsiOpenDatabase(path,IntPtr.Zero,out db)!=0)throw new Exception("open");
 foreach(string table in new[]{"Directory","Component","File","_Streams"}){
 MsiDatabaseOpenView(db,"SELECT * FROM "+table,out v);MsiViewExecute(v,0);
 using(var w=File.CreateText(Path.Combine(dest,table+".txt"))){
 while(MsiViewFetch(v,out r)==0){
 if(table=="_Streams"){
 var name=S(r,1);w.WriteLine(name);
 if(name.EndsWith(".cab",StringComparison.OrdinalIgnoreCase)){
 using(var o=File.Create(Path.Combine(dest,name))){byte[] b=new byte[1048576];uint n=(uint)b.Length;while(MsiRecordReadStream(r,2,b,ref n)==0&&n>0){o.Write(b,0,(int)n);n=(uint)b.Length;}}}
 }else{w.WriteLine(S(r,1)+"|"+S(r,2)+"|"+S(r,3)+"|"+S(r,4));}
 MsiCloseHandle(r);}}
 MsiCloseHandle(v);}
 MsiCloseHandle(db);}
}
