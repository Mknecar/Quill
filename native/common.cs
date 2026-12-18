using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Reflection;
using System.Runtime.InteropServices;
[assembly: AssemblyCompany("Quill contributors")]
[assembly: AssemblyProduct("Quill")]
[assembly: AssemblyCopyright("Copyright 2026 Quill contributors")]
[assembly: AssemblyVersion("1.4.0.0")]
[assembly: AssemblyFileVersion("1.4.0.0")]
[assembly: ComVisible(false)]
namespace Quill {
    internal static class Ui {
        public const string Name="Quill";
        public const string Version="1.4.0";
        public static readonly Color Blue=Color.FromArgb(28,87,220);
        public static readonly Color Ink=Color.FromArgb(17,43,83);
        public static readonly Color Soft=Color.FromArgb(242,247,255);
        public static readonly Color Gray=Color.FromArgb(72,96,126);
        public static readonly string Base=AppDomain.CurrentDomain.BaseDirectory;
        // 使用 .NET Framework 4.8 的路径处理，并尽量缩短临时目录以兼容系统组件。
        public static void EnableLongPaths() {
            AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
            AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
        }
        public static Font Type(float size,bool bold) {
            return new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Point);
        }
        public static Button Button(string caption,bool main) {
            Button b=new Button {Text=caption,AutoSize=false,FlatStyle=FlatStyle.Flat,Height=39,
                ForeColor=main?Color.White:Ink, BackColor=main?Blue:Color.White,Cursor=Cursors.Hand,
                Font=Type(10,true),UseVisualStyleBackColor=false};
            b.FlatAppearance.BorderSize=main?0:1;
            b.FlatAppearance.BorderColor=Color.FromArgb(204,218,241);
            b.FlatAppearance.MouseOverBackColor=main?Color.FromArgb(20,70,186):Soft;
            return b;
        }
        public static Label Label(string caption,float size,bool bold,Color color) {
            return new Label { Text=caption,AutoSize=false,ForeColor=color,Font=Type(size,bold),
                TextAlign=ContentAlignment.MiddleLeft,BackColor=Color.Transparent,UseMnemonic=false };
        }
        public static void Configure(Form f,string title) {
            f.Text=title;
            f.AutoScaleMode=AutoScaleMode.Dpi;
            f.AutoScaleDimensions=new SizeF(96,96);
            f.Font=Type(10,false);
            f.BackColor=Color.White;
            f.StartPosition=FormStartPosition.CenterScreen;
            f.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        public static string Resource(string name) {
            using (Stream s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) {
                if(s==null)throw new InvalidDataException("找不到内置资源");
                using(var reader=new StreamReader(s))return reader.ReadToEnd();
            }
        }
    }
}
