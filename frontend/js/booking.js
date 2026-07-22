document.addEventListener('DOMContentLoaded', function(){
  var btn = document.getElementById('confirmBtn');
  if(!btn) return;
  btn.addEventListener('click', function(){
    var confirmBox = document.getElementById('confirmBox');
    if(confirmBox) confirmBox.style.display = 'block';
    btn.style.display = 'none';
  });
});
